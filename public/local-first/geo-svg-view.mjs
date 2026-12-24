import { geographicBounds, normalizeRegionalPoiLongitude } from './agentic-geo-core.mjs'

const projections = new WeakMap()

/** Fit geographic points into percentage coordinates, preserving geographic aspect and wrapped longitude. */
export function projectGeographicPoints(points, aspect = 1) {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError('Expected a positive viewport aspect ratio')
  const project = makeProjection(points, aspect)
  return points.map(point=>project(point))
}

function makeProjection(points, aspect, minimumSpan = 0, global = false) {
  const [[west,south],[east,north]] = !global && points.length ? geographicBounds(points) : [[-180,-90],[180,90]]
  const middle = (north + south) / 2
  const center = (west + east) / 2
  const cosine = Math.abs(middle) === 90 ? 0 : Math.cos(middle * Math.PI / 180)
  const horizontal = Math.max(minimumSpan, east-west)*cosine
  const vertical = Math.max(minimumSpan, north-south)
  const scale = Math.min(horizontal ? 84*aspect/horizontal : Infinity, vertical ? 76/vertical : Infinity)
  const project = ([longitude,latitude], continuous = false) => Number.isFinite(scale) ? {
    x: 50 + (continuous ? longitude-center : normalizeRegionalPoiLongitude(longitude-center))*cosine*scale/aspect,
    y: 50 + (middle-latitude)*scale,
  } : {x:50,y:50}
  project.inverse = ({x,y}) => Number.isFinite(scale) && cosine
    ? [normalizeRegionalPoiLongitude(center+(x-50)*aspect/(cosine*scale)), Math.max(-90,Math.min(90,middle-(y-50)/scale))]
    : [center,middle]
  return project
}

/** Flatten supported GeoJSON geometries for the shared renderer. Extra axes are ignored. */
export function svgGeometry(input) {
  const places = [], lines = [], polygons = []
  const point = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[1])<=90
  const path = (p, count) => Array.isArray(p) && p.length>=count && p.every(point)
  function append(geometry) {
    const coordinates=geometry?.coordinates
    if (geometry?.type==='GeometryCollection') {
      if (Array.isArray(geometry.geometries)) for (const child of geometry.geometries) append(child)
    } else if (Array.isArray(coordinates)) {
      switch (geometry.type) {
        case 'Point': if (point(coordinates)) places.push(coordinates); break
        case 'MultiPoint': places.push(...coordinates.filter(point)); break
        case 'LineString': if (path(coordinates,2)) lines.push(coordinates); break
        case 'MultiLineString': lines.push(...coordinates.filter(line=>path(line,2))); break
        case 'Polygon': if(coordinates.length && coordinates.every(ring=>path(ring,4))) polygons.push(coordinates); break
        case 'MultiPolygon': polygons.push(...coordinates.filter(poly=>Array.isArray(poly) && poly.length && poly.every(ring=>path(ring,4)))); break
      }
    }
  }
  append(input)
  return {places,lines,polygons}
}

function targetToken(value, fallback) {
  const text = String(value ?? '')
  return text ? Array.from(text, character => character.codePointAt(0).toString(36)).join('-') : String(fallback)
}

/** A standalone, network-free SVG. Features remain caller-owned; geometry is interpreted as WGS84. */
export function renderSvgView(doc, {
  label, places, lines = [], polygons = [], layers = [], water, pointFill, pointOutline, selectedFill,
  width = 640, height = 360, lineIds = [], lineLabels = [], selectedLineIds = [], onSelect, onSelectEdge,
}) {
  if (![width,height].every(value=>Number.isFinite(value) && value > 0)) throw new RangeError('Invalid viewport dimensions')
  if (!Array.isArray(selectedLineIds) || selectedLineIds.some(id => typeof id !== 'string')) {
    throw new TypeError('Selected map line ids must be an array of strings')
  }
  const selectedEdges = new Set(selectedLineIds.map(id => id.trim()).filter(Boolean))
  const edgeTargets = new Map()
  const ns = 'http://www.w3.org/2000/svg'
  const node = (tag, attrs) => {
    const element = doc.createElementNS(ns,tag)
    for (const [key,value] of Object.entries(attrs)) element.setAttribute(key,String(value))
    return element
  }
  const svg = node('svg', {xmlns:ns,viewBox:'0 0 '+width+' '+height, width:'100%',height:'100%',class:'agentic-geo-svg',role:onSelect?'group':'img','aria-label':label})
  const shapes = [{polygons, lines}, ...layers]
  const fit = shapes.filter(layer => layer.fit !== false)
  const extent = [...fit.flatMap(layer=>[...(layer.polygons?.flat(2) ?? []), ...(layer.lines?.flat() ?? [])]),
    ...places.map(place=>place.point)]
  const context = extent.length ? extent : shapes.flatMap(layer=>layer.polygons?.flat(2) ?? [])
  const hasBackground = layers.some(layer => layer.fit === false)
  const global = !extent.length && context.some(([x]) => x <= -179.99) && context.some(([x]) => x >= 179.99)
  const project = makeProjection(context, width/height, hasBackground ? 0.015 : 0, global)
  projections.set(svg, {project, width, height, global});
  const xy = (coord, continuous = false) => {
    const {x,y} = project(coord,continuous)
    return [x*width/100,y*height/100]
  }
  if (water) svg.append(node('rect',{width,height,fill:water,'aria-hidden':'true'}))
  for (const layer of [...layers.filter(layer=>layer.fit===false), shapes[0], ...layers.filter(layer=>layer.fit!==false)]) {
    const paint = {...(layer.fill ? {fill:layer.fill} : {}), ...(layer.stroke ? {stroke:layer.stroke} : {}),
      ...(layer.strokeWidth ? {'stroke-width':layer.strokeWidth} : {}),
      ...(layer.strokeOpacity !== undefined ? {'stroke-opacity':layer.strokeOpacity} : {})}
    for (const polygon of layer.polygons ?? []) {
      const d = polygon.map(ring=>ring.map((point,index)=>(index?'L':'M')+xy(point, global).join(' ')).join(' ')+' Z').join(' ')
      svg.append(node('path',{d,'fill-rule':'evenodd',class:'agentic-geo-area',...paint}))
    }
    for (const [index,line] of (layer.lines ?? []).entries()) {
      const points = line.map(point=>xy(point).join(',')).join(' ')
      const route = node('polyline',{points,class:'agentic-geo-line',...paint,fill:'none'})
      svg.append(route)
      if (layer === shapes[0] && onSelectEdge) {
        const id = String(lineIds[index] ?? 'route-' + (index + 1))
        const edgeLabel = String(lineLabels[index] ?? 'Route ' + (index + 1))
        route.setAttribute('aria-pressed', String(selectedEdges.has(id)))
        const syncSelected = () => {
          const selected = selectedEdges.has(id)
          route.setAttribute('aria-pressed', String(selected))
          target.setAttribute('aria-pressed', String(selected))
        }
        const target = node('polyline',{
          points,class:'agentic-geo-edge-hit',fill:'none',stroke:'transparent','stroke-width':24,
          'pointer-events':'stroke','data-selection-target':'geo.edge.' + targetToken(id,index + 1),
          role:'button',tabindex:0,'aria-label':'Select ' + edgeLabel,'aria-pressed':String(selectedEdges.has(id)),
        })
        edgeTargets.set(id, { route, target })
        const select = () => {
          selectedEdges.clear()
          selectedEdges.add(id)
          for (const entry of edgeTargets.values()) {
            entry.route.setAttribute('aria-pressed', 'false')
            entry.target.setAttribute('aria-pressed', 'false')
          }
          syncSelected()
          onSelectEdge(id)
        }
        target.addEventListener('click', select)
        target.addEventListener('keydown',event=>{
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault(); select()
        })
        const syncPreview = () => {
          const active = target.matches(':hover, :focus')
          route.toggleAttribute('data-agentic-preview', active)
          target.toggleAttribute('data-agentic-preview', active)
        }
        target.addEventListener('pointerenter',syncPreview)
        target.addEventListener('pointerleave',syncPreview)
        target.addEventListener('focusin',syncPreview)
        target.addEventListener('focusout',syncPreview)
        syncSelected()
        svg.append(target)
      }
    }
  }
  for (const [index,place] of places.entries()) {
    const [x,y] = xy(place.point)
    const point = node('g',{transform:'translate('+x+' '+y+')','aria-label':place.label,'data-place-id':place.id})
    const title = node('title',{}); title.textContent = place.label
    point.append(title)
    const selectable = onSelect && place.selectable !== false
    if (selectable) {
      // Keep small map symbols legible while providing a full-size pointer target.
      point.append(node('rect',{x:-22,y:-22,width:44,height:44,fill:'transparent','aria-hidden':'true'}))
    }
    const fill = (place.selected && selectedFill) || pointFill
    point.append(node('circle',{r:place.glyph ? 15 : place.selected ? 8 : 6,class:'agentic-geo-point',
      ...(fill ? {fill} : {}), ...(pointOutline ? {stroke:pointOutline,'stroke-width':2} : {})}))
    if (place.selected !== undefined) point.setAttribute('aria-pressed',String(place.selected))
    if (place.glyph) {
      const text = node('text',{'text-anchor':'middle',dy:'.35em',class:'agentic-geo-glyph'})
      text.textContent = place.glyph
      point.append(text)
    }
    if (selectable) {
      point.setAttribute('tabindex','0'); point.setAttribute('role','button')
      point.setAttribute('data-selection-target','geo.poi.' + targetToken(place.id,index + 1))
      const syncPreview = () => point.toggleAttribute('data-agentic-preview',point.matches(':hover, :focus-within'))
      point.addEventListener('pointerenter',syncPreview)
      point.addEventListener('pointerleave',syncPreview)
      point.addEventListener('focusin',syncPreview)
      point.addEventListener('focusout',syncPreview)
      point.addEventListener('click',()=>onSelect(place.id))
      point.addEventListener('keydown', event=>{
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault(); onSelect(place.id)
      })
    }
    svg.append(point)
  }
  return svg
}

/** Convert client coordinates through the rendered SVG's current viewBox and projection. */
export function svgGeographicPoint(svg, clientX, clientY) {
  const projection = projections.get(svg), matrix = svg.getScreenCTM();
  if (!projection || !matrix) return null;
  const point = svg.createSVGPoint();
  point.x = clientX; point.y = clientY;
  const local = point.matrixTransform(matrix.inverse());
  return projection.project.inverse({x:local.x*100/projection.width, y:local.y*100/projection.height});
}

/** Update the non-interactive highlight without rebuilding map labels or hit targets. */
export function setSvgBoundaryHighlight(svg, feature, paint) {
  const projection = projections.get(svg);
  if (!projection) return;
  projection.highlight?.remove();
  projection.highlight = null;
  if (!feature) return;
  const {project, width, height, global} = projection;
  const paths = svgGeometry(feature.geometry ?? feature).polygons;
  const point = coord => {
    const {x,y} = project(coord, global);
    return [x*width/100,y*height/100].join(' ');
  };
  const d = paths.flatMap(polygon => polygon.map(ring =>
    ring.map((coord, i) => (i ? 'L' : 'M') + point(coord)).join(' ') + ' Z')).join(' ');
  const path = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [key,value] of Object.entries({d, 'fill-rule':'evenodd', fill:paint['fill-color'],
    'fill-opacity':paint['fill-opacity'], stroke:paint['fill-outline-color'], 'stroke-width':1.5,
    'vector-effect':'non-scaling-stroke', 'pointer-events':'none', class:'agentic-geo-boundary-highlight', 'aria-hidden':'true'}))
    path.setAttribute(key, String(value));
  svg.insertBefore(path, svg.querySelector('g[data-place-id]'));
  projection.highlight = path;
}
