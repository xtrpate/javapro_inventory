import { useEffect, useId, useRef, useState } from 'react';

const searchable = value => value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').replace(/[’']/g, '').toLowerCase();

export function SearchPicker({ label, inputLabel = label, items, value, onChange, placeholder, freeText = false, detailLabel }) {
  const id = useId();
  const list = useRef(null);
  const [query, setQuery] = useState(null);
  const [active, setActive] = useState(-1);
  const selected = items.find(item => String(item.id) === String(value));
  const visible = query !== null;
  const text = freeText ? value : query ?? selected?.name ?? '';
  const words = searchable(query ?? '').trim().split(/\s+/);
  const options = items.filter(item => {
    const text = searchable([item.name, item.detail, item.search].filter(Boolean).join(' '));
    return words.every(word => text.includes(word));
  });
  useEffect(() => {
    const row = active >= 0 ? list.current?.ownerDocument.getElementById(id + '-' + active) : null;
    if (row && visible) row.scrollIntoView({ block: 'nearest' });
  }, [active, id, visible]);
  function choose(item) {
    onChange(String(item.id));
    setQuery(null);
    setActive(-1);
  }
  return <div className="demo-picker">
    <label htmlFor={id}>{label}</label>
    <input id={id} aria-label={inputLabel} role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-required={!freeText}
      aria-controls={id + '-list'} aria-activedescendant={visible && options[active] ? id + '-' + active : undefined}
      value={text} placeholder={placeholder} autoComplete="off" maxLength={120}
      onFocus={event => { setQuery(''); event.currentTarget.select(); }}
      onClick={() => { if (!visible) setQuery(''); }}
      onBlur={() => { setQuery(null); setActive(-1); }}
      onChange={event => {
        const next = event.target.value;
        if (freeText) onChange(next);
        setQuery(next);
        setActive(-1);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && visible) {
          event.preventDefault();
          event.stopPropagation();
          setQuery(null);
          setActive(-1);
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (!visible) setQuery('');
          setActive(current => !options.length ? -1 :
            event.key === 'ArrowDown' ? (current + 1) % options.length : current <= 0 ? options.length - 1 : current - 1);
        }
        if (event.key === 'Enter' && visible) {
          event.preventDefault();
          if (options[active >= 0 ? active : 0]) choose(options[active >= 0 ? active : 0]);
        }
      }} />
    <div ref={list} id={id + '-list'} className={'demo-picker-list' + (detailLabel ? ' demo-picker-columns' : '')}
      role="listbox" aria-label={label + ' options'} hidden={!visible}>
      {detailLabel && options.length > 0 && <div className="demo-picker-head" aria-hidden="true">
        <span>{label}</span><span>{detailLabel}</span>
      </div>}
      {options.map((item, index) => <div id={id + '-' + index} key={item.id} role="option"
        aria-selected={index === active || (active < 0 && String(item.id) === String(value))}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>
        <span>{item.name}</span>
        {detailLabel && <span className="demo-picker-detail">{item.detail || 'Not recorded'}</span>}
      </div>)}
      {!options.length && <p role="status">No matches.</p>}
    </div>
  </div>;
}
