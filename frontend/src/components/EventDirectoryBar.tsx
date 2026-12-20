import { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import {
  SPORT_OPTIONS,
  getSportMeta,
  type ClubProfile,
  type SportType,
} from '../types/api';

interface EventDirectoryBarProps {
  presets: ClubProfile[];
  activeClubId: string;
  switching: boolean;
  isOnline: boolean;
  onSelectVenue: (clubId: string) => void;
}

export function EventDirectoryBar({
  presets,
  activeClubId,
  switching,
  isOnline,
  onSelectVenue,
}: EventDirectoryBarProps) {
  const { tx, sportLabel, venueLabel } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [sportFilter, setSportFilter] = useState<'ALL' | SportType>('ALL');

  const availableSports = useMemo(() => {
    const present = new Set(presets.map((p) => p.sportType ?? 'FUTBOL'));
    return SPORT_OPTIONS.filter((opt) => present.has(opt.id));
  }, [presets]);

  const filteredVenues = useMemo(() => {
    if (sportFilter === 'ALL') return presets;
    return presets.filter((p) => (p.sportType ?? 'FUTBOL') === sportFilter);
  }, [presets, sportFilter]);

  if (presets.length <= 1) return null;

  return (
    <section className="cartelera-bar" aria-label={tx('Cartelera multideporte de eventos', 'Multi-sport events schedule')}>
      <div className="cartelera-top">
        <div className="cartelera-heading">
          <span className="cartelera-title">
            🗓️ {tx('Cartelera Multideporte', 'Multi-Sport Schedule')}
          </span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            {tx(
              `${presets.length} recintos en ${availableSports.length} disciplinas`,
              `${presets.length} venues across ${availableSports.length} sports`
            )}
          </span>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded
            ? tx('Ocultar cartelera ▲', 'Hide schedule ▲')
            : tx('Explorar eventos ▼', 'Explore events ▼')}
        </button>
      </div>

      <div
        className="filter-pills cartelera-sport-pills"
        role="group"
        aria-label={tx('Filtrar cartelera por deporte', 'Filter schedule by sport')}
      >
        <button
          type="button"
          className={`filter-pill ${sportFilter === 'ALL' && expanded ? 'active' : ''}`}
          onClick={() => {
            setSportFilter('ALL');
            setExpanded(true);
          }}
        >
          🏟️ {tx('Todos', 'All')} ({presets.length})
        </button>
        {availableSports.map((sport) => {
          const isSelected = sportFilter === sport.id && expanded;
          return (
            <button
              key={sport.id}
              type="button"
              className={`filter-pill ${isSelected ? 'active' : ''}`}
              onClick={() => {
                setSportFilter(sport.id);
                setExpanded(true);
              }}
            >
              {sport.icon} {sportLabel(sport.id)}
            </button>
          );
        })}
      </div>

      {expanded ? (
        <div className="preset-grid cartelera-grid">
          {filteredVenues.map((venue) => {
            const sportMeta = getSportMeta(venue.sportType);
            const isActive = venue.id === activeClubId;
            return (
              <button
                key={venue.id}
                type="button"
                disabled={switching || (!isOnline && !isActive)}
                className={`preset-card ${isActive ? 'active' : ''}`}
                onClick={() => {
                  onSelectVenue(venue.id);
                  setExpanded(false);
                }}
              >
                <span
                  className="preset-swatch"
                  style={{
                    background: `linear-gradient(135deg, ${venue.primaryColor}, ${venue.accentColor})`,
                  }}
                >
                  {venue.logoUrl ? (
                    <img
                      src={venue.logoUrl}
                      alt={`${tx('Logo de', 'Logo of')} ${venue.clubName}`}
                      className="club-emblem-img"
                    />
                  ) : (
                    venue.emblem
                  )}
                </span>
                <div className="cartelera-card-body">
                  <div className="cartelera-card-sport">
                    {sportMeta.icon} {sportLabel(venue.sportType)} · {venueLabel(venue.venueType)}
                  </div>
                  <strong>{venue.clubName}</strong>
                  <div className="muted" style={{ fontSize: '0.78rem' }}>
                    {venue.eventName}
                  </div>
                  <div className="muted" style={{ fontSize: '0.75rem' }}>
                    📍 {venue.stadiumName}, {venue.city} · {venue.eventDate}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
