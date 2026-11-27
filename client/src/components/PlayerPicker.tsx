import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { useApi } from '../api';
import type { TierBase } from '../api';
import { VoxelAvatar } from './Voxel';

type PlayerOption = {
  id: number;
  username: string;
  country: string | null;
  elo: number | null;
  wins: number;
  losses: number;
  tier: TierBase | null;
};

function useDebounced(value: string, delay = 220) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function PlayerPicker({
  value,
  onChange,
  exclude = [],
  placeholder = 'Select player'
}: {
  value: string;
  onChange: (username: string) => void;
  exclude?: string[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query);
  const wrapper = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const { data, loading } = useApi<{ players: PlayerOption[] }>(
    open ? `/api/players?search=${encodeURIComponent(debounced)}&limit=16` : null
  );

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (wrapper.current && !wrapper.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => searchRef.current?.focus(), 30);
    }
  }, [open]);

  const excluded = new Set([...exclude.map((name) => name.toLowerCase()), value.toLowerCase()].filter(Boolean));

  return (
    <div className="picker" ref={wrapper}>
      <button type="button" className={`picker-trigger ${value ? 'has-value' : ''}`} onClick={() => setOpen((state) => !state)}>
        {value ? (
          <>
            <VoxelAvatar username={value} size={22} />
            <span className="picker-name">{value}</span>
            <span
              className="picker-clear"
              role="button"
              tabIndex={0}
              aria-label={`Clear ${value}`}
              onClick={(event) => {
                event.stopPropagation();
                onChange('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.stopPropagation();
                  onChange('');
                }
              }}
            >
              <X size={13} />
            </span>
          </>
        ) : (
          <span className="picker-placeholder">{placeholder}</span>
        )}
        <ChevronDown size={14} className="picker-caret" />
      </button>

      {open ? (
        <div className="picker-pop">
          <div className="picker-search">
            <Search size={14} />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search username"
              aria-label="Search players"
            />
          </div>
          <div className="picker-list">
            {loading ? <div className="picker-hint">Searching…</div> : null}
            {!loading && data?.players.length === 0 ? <div className="picker-hint">No players found.</div> : null}
            {data?.players.map((player) => {
              const taken = excluded.has(player.username.toLowerCase());
              return (
                <button
                  key={player.id}
                  type="button"
                  className={`picker-option ${taken ? 'is-taken' : ''}`}
                  onClick={() => {
                    if (taken) return;
                    onChange(player.username);
                    setOpen(false);
                  }}
                  disabled={taken}
                >
                  <VoxelAvatar username={player.username} size={24} />
                  <span className="picker-option-name">{player.username}</span>
                  {player.tier ? (
                    <span className="picker-option-tier" style={{ color: player.tier.color }}>
                      {player.tier.name}
                    </span>
                  ) : null}
                  <span className="picker-option-elo mono">{player.elo ?? '—'}</span>
                  {taken ? <span className="picker-option-taken">Selected</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
