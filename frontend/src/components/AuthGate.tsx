import { useState } from 'react';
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
  const [operatorName, setOperatorName] = useState(
    requiredRole === 'ADMIN' ? 'Administración del Recinto' : 'Operador Puerta 4'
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
    <section className="auth-gate-shell" aria-label="Acceso operativo protegido">
      <div className="auth-gate-card">
        <div className="auth-gate-badge">
          {isAdminGate ? '👑 Rol requerido: ADMIN' : '🛡️ Rol requerido: STAFF o ADMIN'}
        </div>

        <h2>
          {isAdminGate
            ? `Acceso al Panel Organizador — ${club.shortName}`
            : `Acceso al Escáner Staff — ${club.stadiumName}`}
        </h2>

        <p className="muted">
          {isAdminGate
            ? 'Inicia sesión como administrador para editar la marca blanca, gestionar boletos/alimentos/souvenirs y consultar el tablero de ventas.'
            : 'Inicia sesión como staff de puerta, barra o tienda para validar y canjear pases QR de forma atómica.'}
        </p>

        {currentSession && currentSession.user.role !== requiredRole ? (
          <div className="alert-info">
            Sesión actual: <strong>{currentSession.user.name}</strong> ({currentSession.user.role}).
            Esta vista requiere permisos de <strong>{requiredRole}</strong>.
          </div>
        ) : null}

        {errorMsg ? <div className="alert-error">{errorMsg}</div> : null}

        <form className="auth-gate-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Nombre del operador (opcional)</span>
            <input
              type="text"
              value={operatorName}
              onChange={(e) => setOperatorName(e.target.value)}
              placeholder={
                isAdminGate ? 'Ej. Dirección de Taquilla' : 'Ej. Puerta 4 · Turno Noche'
              }
              maxLength={80}
            />
          </label>

          <label className="field">
            <span>Clave operativa ({requiredRole})</span>
            <input
              type="password"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Ingresa la clave de acceso..."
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
                ? 'Validando acceso...'
                : isAdminGate
                  ? 'Entrar como Admin'
                  : 'Entrar al Escáner'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={onBackToStorefront}
            >
              Volver a la Tienda
            </button>
          </div>
        </form>

        {import.meta.env.DEV ? (
          <div className="auth-dev-hint">
            <span>Modo desarrollo: clave por defecto</span>{' '}
            <code>{DEV_DEMO_PASSCODES[requiredRole]}</code>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setPasscode(DEV_DEMO_PASSCODES[requiredRole])}
            >
              Autocompletar
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
