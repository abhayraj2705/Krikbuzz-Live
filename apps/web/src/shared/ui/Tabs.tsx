import { type KeyboardEvent, useRef } from 'react';

export interface Tab {
  id: string;
  label: string;
}

interface TabListProps {
  label: string;
  tabs: Tab[];
  selected: string;
  onSelect: (id: string) => void;
  /** Tab ids become `${idPrefix}-tab-${id}`; their panels must use `${idPrefix}-panel-${id}`. */
  idPrefix: string;
  className?: string;
}

export const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`;
export const panelId = (prefix: string, id: string) => `${prefix}-panel-${id}`;

/** The WAI-ARIA tabs pattern: one tab stop, arrow keys move and select, Home and End jump. */
export function TabList({ label, tabs, selected, onSelect, idPrefix, className = '' }: TabListProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent) => {
    const current = tabs.findIndex((t) => t.id === selected);
    const last = tabs.length - 1;
    const next =
      event.key === 'ArrowRight' ? (current === last ? 0 : current + 1)
      : event.key === 'ArrowLeft' ? (current === 0 ? last : current - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    onSelect(tabs[next]!.id);
    refs.current[next]?.focus();
  };

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={`flex shrink-0 overflow-x-auto border-b border-rule [scrollbar-width:none] ${className}`}>
      {tabs.map((tab, i) => {
        const active = tab.id === selected;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={tabId(idPrefix, tab.id)}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={panelId(idPrefix, tab.id)}
            tabIndex={active ? 0 : -1}
            onClick={(event) => {
              onSelect(tab.id);
              // Tabs that do not fit scroll sideways: bring one tapped at the edge fully into view. Missing in jsdom.
              event.currentTarget.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
            }}
            className={`-mb-px min-h-11 flex-1 border-b-2 px-3 whitespace-nowrap text-sm font-semibold focus-visible:-outline-offset-2 ${
              active ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
