// Controlled stop picker and time budget. The host owns the network and route state.
export function filterOrigins(stops, query) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/);
  return stops.filter(stop => {
    const label = [stop.name, ...stop.codes].join(' ').toLocaleLowerCase();
    return words.every(word => label.includes(word));
  });
}

export function mountTransitControl(root, {stops, scheduled, onChange}) {
  const doc = root.ownerDocument;
  const make = (tag, text) => {
    const n = doc.createElement(tag);
    if (text) n.textContent = text;
    return n;
  };
  root.classList.add('agentic-transit');
  const choices = [...stops].sort((a,b) => a.name.localeCompare(b.name));
  const origin = make('select');
  origin.setAttribute('aria-label','Starting stop');
  const option = stop => make('option',stop.name + ' · ' + stop.codes.join(' / '));
  for (const stop of choices) {
    const node = option(stop);
    node.value = stop.id;
    origin.append(node);
  }
  const search = make('input');
  search.type = 'search';
  search.placeholder = 'Find stop';
  search.autocomplete = 'off';
  search.setAttribute('aria-label','Find a starting stop');
  const matches = make('div');
  matches.className = 'agentic-transit-options';
  matches.hidden = true;
  function close() {
    matches.hidden = true;
    matches.replaceChildren();
    search.value = '';
  }
  function select(stop) {
    close();
    origin.value = stop.id;
    origin.focus({preventScroll:true});
    onChange({origin:stop.id});
  }
  let options=[];
  search.addEventListener('input', () => {
    const term = search.value.trim();
    if (!term) { close(); return; }
    options = filterOrigins(choices,term).slice(0,6);
    matches.replaceChildren();
    matches.hidden = false;
    if (!options.length) matches.append(make('p','No matching stops'));
    for (const stop of options) {
      const button = make('button',option(stop).textContent);
      button.type = 'button';
      button.addEventListener('click',()=>select(stop));
      matches.append(button);
    }
  });
  search.addEventListener('keydown',event=>{
    if (matches.hidden || event.isComposing) return;
    if (event.key==='Enter' && options.length) { event.preventDefault(); select(options[0]); }
    if (event.key==='ArrowDown') { event.preventDefault(); matches.querySelector('button')?.focus(); }
  });
  root.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !matches.hidden) { close(); search.focus(); }
  });
  root.addEventListener('focusout',event=>{if (event.relatedTarget && !root.contains(event.relatedTarget)) close();});
  origin.addEventListener('change',()=>{ close(); onChange({origin:origin.value}); });
  const label=make('span','From');
  const budget=make('div','Time limit');
  const value=make('output');
  budget.append(value);
  const range=make('input');
  Object.assign(range,{type:'range',className:'agentic-slider',min:15,max:90,step:15});
  range.setAttribute('aria-label','Time limit in minutes');
  range.addEventListener('input',()=>onChange({minutes:Number(range.value)}));
  const ends=make('div');
  ends.append(make('span','15 min'),make('span','90 min'));
  ends.className='agentic-transit-scale';
  const time=make('input');
  time.type='time';
  time.setAttribute('aria-label','Depart at');
  time.addEventListener('change',()=>{
    if (time.value) onChange({time:time.value});
    else time.value=time.defaultValue;
  });
  root.replaceChildren(label,search,matches,origin);
  if (scheduled) root.append(make('span','Depart at · local time'),time);
  root.append(budget,range,ends);
  return state=>{
    if (origin.value!==state.origin) { close(); origin.value=state.origin; }
    range.value=state.minutes;
    value.textContent=state.minutes+' min';
    range.setAttribute('aria-valuetext',state.minutes+' minutes');
    if (scheduled) time.value=time.defaultValue=state.time;
  };
}
