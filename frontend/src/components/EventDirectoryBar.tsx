import { useMemo, useState } from 'react';
import {
  SPORT_OPTIONS,
  getSportMeta,
  getVenueMeta,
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
    <section className="cartelera-bar" aria-label="Cartelera multideporte de eventos">
      <div className="cartelera-top">
        <div className="cartelera-heading">
          <span className="cartelera-title">🗓️ Cartelera Multideporte</span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            {presets.length} recintos en {availableSports.length} disciplinas
          </span>
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Ocultar cartelera ▲' : 'Explorar eventos ▼'}
        </button>
      </div>

      <div
        className="filter-pills cartelera-sport-pills"
        role="group"
        aria-label="Filtrar cartelera por deporte"
      >
        <button
          type="button"
          className={`filter-pill ${sportFilter === 'ALL' && expanded ? 'active' : ''}`}
          onClick={() => {
            setSportFilter('ALL');
            setExpanded(true);
          }}
        >
          🏟️ Todos ({presets.length})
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
              {sport.icon} {sport.label}
            </button>
          );
        })}
      </div>

      {expanded ? (
        <div className="preset-grid cartelera-grid">
          {filteredVenues.map((venue) => {
            const sportMeta = getSportMeta(venue.sportType);
            const venueMeta = getVenueMeta(venue.venueType);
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
                      alt={`Logo de ${venue.clubName}`}
                      className="club-emblem-img"
                    />
                  ) : (
                    venue.emblem
                  )}
                </span>
                <div className="cartelera-card-body">
                  <div className="cartelera-card-sport">
                    {sportMeta.icon} {sportMeta.label} · {venueMeta.label}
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
