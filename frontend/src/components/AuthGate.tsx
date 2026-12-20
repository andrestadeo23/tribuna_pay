import { useState } from 'react';
import { useI18n } from '../i18n';
import { ApiClientError, loginOperator } from '../services/apiClient';
import type { AuthSession, ClubProfile, OperatorRole } from '../types/api';

interface AuthGateProps {
  requiredRole: OperatorRole;
  currentSession: AuthSession | null;
  club: ClubProfile;
  onAuthenticated: (session: AuthSession) => void;
  onBackToStorefront: () => void;
}

const DEV_DEMO_PASSCODES: Record<OperatorRole, string> = {
  ADMIN: 'admin-codi-2026',
  STAFF: 'staff-codi-2026',
};

export function AuthGate({
  requiredRole,
  currentSession,
  club,
  onAuthenticated,
  onBackToStorefront,
}: AuthGateProps) {
  const { tx } = useI18n();
  const [operatorName, setOperatorName] = useState(
    requiredRole === 'ADMIN'
      ? tx('Administración del Recinto', 'Venue Admin')
      : tx('Operador Puerta 4', 'Gate 4 Operator')
  );
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAdminGate = requiredRole === 'ADMIN';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) return;

    setLoading(true);
    setErrorMsg(null);
    try {
      const session = await loginOperator({
        role: requiredRole,
        passcode: passcode.trim(),
        operatorName: operatorName.trim() || undefined,
      });
      setPasscode('');
      onAuthenticated(session);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMsg(error.message);
      } else {
        setErrorMsg(
          'No se pudo validar la clave operativa. Verifica la conexión con el backend.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="auth-gate-shell" aria-label={tx('Acceso operativo protegido', 'Protected operator access')}>
      <div className="auth-gate-card">
        <div className="auth-gate-badge">
          {isAdminGate
            ? `👑 ${tx('Rol requerido: ADMIN', 'Required role: ADMIN')}`
            : `🛡️ ${tx('Rol requerido: STAFF o ADMIN', 'Required role: STAFF or ADMIN')}`}
        </div>

        <h2>
          {isAdminGate
            ? `${tx('Acceso al Panel Organizador', 'Organizer Panel Access')} — ${club.shortName}`
            : `${tx('Acceso al Escáner Staff', 'Staff Scanner Access')} — ${club.stadiumName}`}
        </h2>

        <p className="muted">
          {isAdminGate
            ? tx(
                'Inicia sesión como administrador para editar la marca blanca, gestionar eventos, boletos/alimentos/souvenirs y consultar el tablero de ventas.',
                'Sign in as an administrator to manage white-label branding, events, tickets/concessions/merch, and view the sales dashboard.'
              )
            : tx(
                'Inicia sesión como staff de puerta, barra o tienda para validar y canjear pases QR de forma atómica.',
                'Sign in as gate, bar, or merch staff to atomically validate and redeem QR passes.'
              )}
        </p>

        {currentSession && currentSession.user.role !== requiredRole ? (
          <div className="alert-info">
            {tx('Sesión actual:', 'Current session:')}{' '}
            <strong>{currentSession.user.name}</strong> ({currentSession.user.role}).{' '}
            {tx('Esta vista requiere permisos de', 'This view requires')}{' '}
            <strong>{requiredRole}</strong>.
          </div>
        ) : null}

        {errorMsg ? <div className="alert-error">{errorMsg}</div> : null}

        <form className="auth-gate-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>{tx('Nombre del operador (opcional)', 'Operator name (optional)')}</span>
            <input
              type="text"
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              placeholder={
                isAdminGate
                  ? tx('Ej. Dirección de Taquilla', 'e.g. Box Office Lead')
                  : tx('Ej. Puerta 4 · Turno Noche', 'e.g. Gate 4 · Night Shift')
              }
              maxLength={80}
            />
          </label>

          <label className="field">
            <span>
              {tx('Clave operativa', 'Operator passcode')} ({requiredRole})
            </span>
            <input
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={tx('Ingresa la clave de acceso...', 'Enter access passcode...')}
              autoComplete="current-password"
              required
            />
          </label>

          <div className="auth-gate-actions">
            <button
              type="submit"
              className="btn-primary"
              disabled={loading || !passcode.trim()}
            >
              {loading
                ? tx('Validando acceso...', 'Validating access...')
                : isAdminGate
                  ? tx('Entrar como Admin', 'Sign in as Admin')
                  : tx('Entrar al Escáner', 'Open Scanner')}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={onBackToStorefront}
            >
              {tx('Volver a la Tienda', 'Back to Store')}
            </button>
          </div>
        </form>

        {import.meta.env.DEV ? (
          <div className="auth-dev-hint">
            <span>{tx('Modo desarrollo: clave por defecto', 'Dev mode: default passcode')}</span>{' '}
            <code>{DEV_DEMO_PASSCODES[requiredRole]}</code>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setPasscode(DEV_DEMO_PASSCODES[requiredRole])}
            >
              {tx('Autocompletar', 'Autofill')}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
