import { geographicBounds, unwrapRegionalPoiLongitude } from './agentic-geo-core.mjs'

/** Fit geographic points into percentage coordinates, preserving geographic aspect and wrapped longitude. */
export function projectGeographicPoints(points, aspect = 1) {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError('Expected a positive viewport aspect ratio')
  if (!points.length) return []
  const [[west,south],[east,north]] = geographicBounds(points)
  const middle = (north + south) / 2
  const cosine = Math.abs(middle) === 90 ? 0 : Math.cos(middle * Math.PI / 180)
  const width = (east-west)*cosine
  const scale = Math.min(width ? 84*aspect/width : Infinity, north>south ? 76/(north-south) : Infinity)
  return points.map(([longitude,latitude]) => Number.isFinite(scale) ? {
    x: 50 + ((unwrapRegionalPoiLongitude(longitude,{west})-west) - (east-west)/2)*cosine*scale/aspect,
    y: 50 + (middle-latitude)*scale,
  } : {x:50,y:50})
}

/** A standalone, network-free SVG. Features remain caller-owned; geometry is interpreted as WGS84. */
export function renderSvgView(doc, { label, places, lines = [], polygons = [], width = 640, height = 360, onSelect }) {
  if (![width,height].every(value=>Number.isFinite(value) && value > 0)) throw new RangeError('Invalid viewport dimensions')
  const ns = 'http://www.w3.org/2000/svg'
  const node = (tag, attrs) => {
    const element = doc.createElementNS(ns,tag)
    for (const [key,value] of Object.entries(attrs)) element.setAttribute(key,String(value))
    return element
  }
  const svg = node('svg', {xmlns:ns,viewBox:'0 0 '+width+' '+height, width:'100%',height:'100%',class:'agentic-geo-svg',role:onSelect?'group':'img','aria-label':label})
  const rings = polygons.flat()
  const coordinates = [...rings.flat(), ...lines.flat(), ...places.map(place=>place.point)]
  const positions = projectGeographicPoints(coordinates,width/height)
  let offset = 0
  const next = () => {
    const {x,y} = positions[offset++]
    return [x*width/100,y*height/100]
  }
  for (const polygon of polygons) {
    const d = polygon.map(ring=>ring.map((_,index)=>(index?'L':'M')+next().join(' ')).join(' ')+' Z').join(' ')
    svg.append(node('path',{d,'fill-rule':'evenodd',class:'agentic-geo-area'}))
  }
  for (const line of lines) svg.append(node('polyline',{points:line.map(()=>next().join(',')).join(' '),fill:'none',class:'agentic-geo-line'}))
  for (const place of places) {
    const [x,y] = next()
    const point = node('g',{transform:'translate('+x+' '+y+')','aria-label':place.label,'data-place-id':place.id})
    const title = node('title',{}); title.textContent = place.label
    point.append(title)
    const selectable = onSelect && place.selectable !== false
    if (selectable) {
      // Keep small map symbols legible while providing a full-size pointer target.
      point.append(node('rect',{x:-22,y:-22,width:44,height:44,fill:'transparent','aria-hidden':'true'}))
    }
    point.append(node('circle',{r:place.glyph ? 15 : 6,class:'agentic-geo-point'}))
    if (place.glyph) {
      const text = node('text',{'text-anchor':'middle',dy:'.35em',class:'agentic-geo-glyph'})
      text.textContent = place.glyph
      point.append(text)
    }
    if (selectable) {
      point.setAttribute('tabindex','0'); point.setAttribute('role','button')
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
