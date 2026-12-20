import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  CatalogSection,
  EventStatus,
  SportType,
  VenueType,
} from './types/api';

export type Locale = 'es' | 'en';

const LANG_STORAGE_KEY = 'tribunapay:lang:v1';

function getInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'es' || saved === 'en') return saved;
    if (
      typeof navigator !== 'undefined' &&
      navigator.language?.toLowerCase().startsWith('en')
    ) {
      return 'en';
    }
  } catch {
    // Ignore storage errors
  }
  return 'es';
}

const SPORT_LABELS_EN: Record<SportType, string> = {
  FUTBOL: 'Soccer',
  BEISBOL: 'Baseball',
  BASQUETBOL: 'Basketball',
  BOX_MMA: 'Boxing / MMA',
  LUCHA_LIBRE: 'Lucha Libre',
  TENIS_PADEL: 'Tennis / Padel',
  AMERICANO: 'American Football',
  ATLETISMO_CARRERAS: 'Running / Athletics',
  MOTOR: 'Motorsport',
  OTRO: 'Other Sport / Arena',
};

const SPORT_LABELS_ES: Record<SportType, string> = {
  FUTBOL: 'Fútbol',
  BEISBOL: 'Béisbol',
  BASQUETBOL: 'Basquetbol',
  BOX_MMA: 'Box / MMA',
  LUCHA_LIBRE: 'Lucha Libre',
  TENIS_PADEL: 'Tenis / Pádel',
  AMERICANO: 'Fútbol Americano',
  ATLETISMO_CARRERAS: 'Atletismo / Carreras',
  MOTOR: 'Automovilismo / Motor',
  OTRO: 'Otro Deporte / Arena',
};

const VENUE_LABELS_EN: Record<VenueType, string> = {
  ESTADIO: 'Stadium',
  PARQUE_BEISBOL: 'Ballpark',
  ARENA: 'Arena / Gym',
  CLUB_DEPORTIVO: 'Sports Club / Courts',
  AUTODROMO: 'Racetrack / Circuit',
  RUTA_EXTERIOR: 'Outdoor Course / Route',
  FORO_MULTIUSOS: 'Multi-Purpose Venue',
};

const VENUE_LABELS_ES: Record<VenueType, string> = {
  ESTADIO: 'Estadio',
  PARQUE_BEISBOL: 'Parque de Béisbol',
  ARENA: 'Arena / Gimnasio',
  CLUB_DEPORTIVO: 'Club Deportivo / Canchas',
  AUTODROMO: 'Autódromo / Circuito',
  RUTA_EXTERIOR: 'Ruta / Circuito Exterior',
  FORO_MULTIUSOS: 'Foro / Recinto Multiusos',
};

const EVENT_STATUS_LABELS_EN: Record<EventStatus, string> = {
  UPCOMING: 'Upcoming',
  LIVE: '🔴 Live',
  FINISHED: 'Finished',
  CANCELLED: 'Cancelled',
};

const EVENT_STATUS_LABELS_ES: Record<EventStatus, string> = {
  UPCOMING: 'Próximo',
  LIVE: '🔴 En vivo',
  FINISHED: 'Finalizado',
  CANCELLED: 'Cancelado',
};

export interface I18nContextValue {
  locale: Locale;
  isEn: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  tx: (es: string, en: string) => string;
  sportLabel: (sportType?: SportType | null) => string;
  venueLabel: (venueType?: VenueType | null) => string;
  eventStatusLabel: (status?: EventStatus | null) => string;
  sectionLabel: (section: CatalogSection) => {
    icon: string;
    label: string;
    shortLabel: string;
  };
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => getInitialLocale());

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title =
      locale === 'en'
        ? 'TribunaPay — Sports Events & Venues Sales Platform'
        : 'TribunaPay — Plataforma de Ventas para Eventos Deportivos';
    try {
      localStorage.setItem(LANG_STORAGE_KEY, locale);
    } catch {
      // Ignore storage errors
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => (prev === 'es' ? 'en' : 'es'));
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const isEn = locale === 'en';
    const tx = (es: string, en: string) => (isEn ? en : es);

    const sportLabel = (sportType?: SportType | null) => {
      const key = sportType ?? 'FUTBOL';
      return isEn
        ? (SPORT_LABELS_EN[key] ?? SPORT_LABELS_EN.FUTBOL)
        : (SPORT_LABELS_ES[key] ?? SPORT_LABELS_ES.FUTBOL);
    };

    const venueLabel = (venueType?: VenueType | null) => {
      const key = venueType ?? 'ESTADIO';
      return isEn
        ? (VENUE_LABELS_EN[key] ?? VENUE_LABELS_EN.ESTADIO)
        : (VENUE_LABELS_ES[key] ?? VENUE_LABELS_ES.ESTADIO);
    };

    const eventStatusLabel = (status?: EventStatus | null) => {
      const key = status ?? 'UPCOMING';
      return isEn
        ? (EVENT_STATUS_LABELS_EN[key] ?? EVENT_STATUS_LABELS_EN.UPCOMING)
        : (EVENT_STATUS_LABELS_ES[key] ?? EVENT_STATUS_LABELS_ES.UPCOMING);
    };

    const sectionLabel = (section: CatalogSection) => {
      if (section === 'TICKET') {
        return {
          icon: '🎟️',
          label: tx('Entradas', 'Tickets'),
          shortLabel: tx('ENTRADA', 'TICKET'),
        };
      }
      if (section === 'SOUVENIR') {
        return {
          icon: '🧣',
          label: tx('Souvenirs', 'Merch'),
          shortLabel: tx('SOUVENIR', 'MERCH'),
        };
      }
      return {
        icon: '🍺',
        label: tx('Alimentos y Bebidas', 'Food & Drinks'),
        shortLabel: tx('ALIMENTOS', 'CONCESSIONS'),
      };
    };

    return {
      locale,
      isEn,
      setLocale,
      toggleLocale,
      tx,
      sportLabel,
      venueLabel,
      eventStatusLabel,
      sectionLabel,
    };
  }, [locale, setLocale, toggleLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
