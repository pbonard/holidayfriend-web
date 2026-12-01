'use client';

import { type Ref, useEffect, useId, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import * as stylex from '@stylexjs/stylex';
import { auth } from '@/styles/tokens.stylex';
import type { Place } from '@/types/post';
import CloseIcon from '@/components/icons/CloseIcon';
import SearchIcon from '@/components/icons/SearchIcon';
import { type CityOption, searchCities } from '@/utils/citySearch';

// three.js and the map only load once a globe opens, and only in the browser
const CityGlobe = dynamic(() => import('@/components/CityGlobe'), {
  ssr: false,
  loading: () => <div {...stylex.props(styles.globeLoading)} />,
});

type CitySearchProps = {
  onPick: (place: Place) => void;
  // the input's accessible name and placeholder
  label?: string;
  autoFocus?: boolean;
  // for a form: its field's ref, so a failed submit focuses it, and the error it shows
  inputRef?: Ref<HTMLInputElement>;
  invalid?: boolean;
  describedBy?: string;
  // the explore screen's: focusing the search opens a globe under it, to pick a city on
  globe?: boolean;
  // the city shown now, marked on the globe
  current?: Place | null;
};

// a search over the cities of the list, for exploring a city and for where a profile is based in.
// only a city of the list can be picked, what's typed and not picked is dropped
export default function CitySearch({
  onPick,
  label = 'Search a city or country',
  autoFocus,
  inputRef,
  invalid,
  describedBy,
  globe = false,
  current = null,
}: CitySearchProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  // the globe's panel. it opens with the focus but doesn't close with it: dragging the globe takes the focus off
  // the input. a pick, esc, the focus moving elsewhere or a click outside close it
  const [panelOpen, setPanelOpen] = useState(false);
  const showPanel = globe && panelOpen;

  const results = focused || showPanel ? searchCities(query) : [];
  const open = results.length > 0;

  useEffect(() => {
    if (!showPanel) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setPanelOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [showPanel]);

  const pickPlace = (place: Place) => {
    onPick(place);
    setQuery('');
    setActive(0);
    setPanelOpen(false);
  };
  const pick = (option: CityOption) =>
    pickPlace({ country: option.country, city: option.city });

  const list = open && (
    <ul
      id={listId}
      role="listbox"
      {...stylex.props(globe ? styles.panelList : styles.list)}
    >
      {results.map((option, index) => (
        <li
          key={`${option.country}-${option.city}`}
          id={`${listId}-${index}`}
          role="option"
          aria-selected={index === active}
          // mousedown would blur the input and close the list before the click lands
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => pick(option)}
          onMouseEnter={() => setActive(index)}
          {...stylex.props(
            styles.option,
            index === active && styles.optionActive,
          )}
        >
          {option.label}
        </li>
      ))}
    </ul>
  );

  return (
    <div
      ref={rootRef}
      // tabbing out of the search and its panel closes it. a click on the globe moves the focus to nothing
      // (relatedTarget null), and that keeps it open
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setPanelOpen(false);
        }
      }}
      {...stylex.props(styles.root)}
    >
      <SearchIcon size={18} xstyle={styles.icon} />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        autoFocus={autoFocus}
        placeholder={label}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onFocus={() => {
          setFocused(true);
          setPanelOpen(true);
        }}
        // focused already, after esc closed the panel
        onClick={() => setPanelOpen(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && open) {
            event.preventDefault();
            setActive((index) => (index + 1) % results.length);
          } else if (event.key === 'ArrowUp' && open) {
            event.preventDefault();
            setActive((index) => (index - 1 + results.length) % results.length);
          } else if (event.key === 'Enter') {
            // in a form, enter would submit it with nothing picked
            event.preventDefault();
            if (open) {
              pick(results[active]);
              event.currentTarget.blur();
            }
          } else if (event.key === 'Escape') {
            // the typed city first, then the globe
            if (query) {
              setQuery('');
            } else {
              setPanelOpen(false);
            }
          }
        }}
        {...stylex.props(styles.input, invalid && styles.inputInvalid)}
      />
      {showPanel ? (
        <div {...stylex.props(styles.panel)}>
          {list}
          <CityGlobe
            current={current}
            matches={results}
            active={open ? results[active] : null}
            onPick={(place) => {
              pickPlace(place);
              // the input may still have the focus from typing
              if (document.activeElement instanceof HTMLElement) {
                document.activeElement.blur();
              }
            }}
          />
          <div {...stylex.props(styles.footer)}>
            <p {...stylex.props(styles.hint)}>
              Drag to turn the globe, tap a city to explore it
            </p>
            <button
              type="button"
              aria-label="Close the globe"
              onClick={() => setPanelOpen(false)}
              {...stylex.props(styles.close)}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        </div>
      ) : (
        !globe && list
      )}
    </div>
  );
}

const styles = stylex.create({
  // what the icon and the list are placed against
  root: {
    position: 'relative',
    width: '100%',
  },
  icon: {
    position: 'absolute',
    top: '50%',
    left: '16px',
    transform: 'translateY(-50%)',
    color: auth.muted,
    pointerEvents: 'none',
  },
  input: {
    width: '100%',
    height: '48px',
    paddingLeft: '44px',
    paddingRight: '14px',
    borderWidth: '1px',
    borderStyle: 'solid',
    // lighter on hover as the tabs and buttons, the accent while typing in it
    borderColor: {
      default: auth.border,
      ':hover': auth.muted,
      ':focus': auth.link,
    },
    borderRadius: '10px',
    outline: 'none',
    backgroundColor: auth.control,
    transition: 'border-color 120ms ease',
    color: auth.text,
    fontFamily: 'inherit',
    // 16px keeps ios safari from zooming in on focus
    fontSize: '16px',
    '::placeholder': {
      color: auth.placeholder,
    },
  },
  inputInvalid: {
    borderColor: auth.danger,
  },
  list: {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    left: 0,
    right: 0,
    zIndex: 10,
    maxHeight: '320px',
    overflowY: 'auto',
    padding: '6px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: auth.border,
    borderRadius: '12px',
    backgroundColor: auth.surface,
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
    listStyle: 'none',
  },
  // under the search, over what's below it: the results, then the globe
  panel: {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    left: 0,
    right: 0,
    zIndex: 10,
    padding: '6px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: auth.border,
    borderRadius: '12px',
    backgroundColor: auth.surface,
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)',
  },
  // what the close button is placed against
  // the hint centered under the globe and the ✕ at its right, level with it. the empty first column is as wide
  // as the button, so the hint stays in the middle
  footer: {
    display: 'grid',
    gridTemplateColumns: '26px minmax(0, 1fr) 26px',
    alignItems: 'center',
    columnGap: '8px',
  },
  // as the modal's ✕
  close: {
    gridColumnStart: 3,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '26px',
    height: '26px',
    padding: 0,
    borderWidth: 0,
    borderRadius: '50%',
    backgroundColor: { default: 'transparent', ':hover': auth.control },
    color: { default: auth.muted, ':hover': auth.text },
    cursor: 'pointer',
    outline: { default: 'none', ':focus-visible': `2px solid ${auth.link}` },
  },
  // about four results, the globe keeps its room
  panelList: {
    maxHeight: '172px',
    overflowY: 'auto',
    marginBottom: '6px',
    paddingBottom: '6px',
    borderBottomWidth: '1px',
    borderBottomStyle: 'solid',
    borderBottomColor: auth.border,
    listStyle: 'none',
  },
  // the globe's room while three.js loads, so the panel doesn't jump
  globeLoading: {
    width: '100%',
    aspectRatio: '1',
    maxHeight: 'min(420px, 60vh)',
  },
  hint: {
    gridColumnStart: 2,
    textAlign: 'center',
    fontSize: '13px',
    color: auth.muted,
  },
  option: {
    paddingBlock: '10px',
    paddingInline: '12px',
    borderRadius: '8px',
    fontSize: '15px',
    lineHeight: 1.4,
    cursor: 'pointer',
  },
  optionActive: {
    backgroundColor: auth.control,
  },
});
