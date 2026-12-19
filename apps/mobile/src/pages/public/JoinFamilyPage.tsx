import { useRkBack, useBackSwipe } from '../../hooks/useRkBack';
import React, { useRef, useState } from 'react';
import { IonContent, IonPage } from '@ionic/react';
import { useHistory, useLocation } from 'react-router-dom';
import { api, ApiError } from '../../lib/api';
import { pendingInvitation } from '../../lib/pending-invitation';
import { useAuthStore } from '../../stores/auth.store';

/** Rejoindre une famille — porté de la maquette Rekonect (écran join). */

const LENGTH = 6;

const JoinFamilyForm: React.FC = () => {
  const history = useHistory();
  const connected = useAuthStore(s => !!s.user && !s.user.is_anonymous);
  const goBack = useRkBack('/login');
  const back = () => {
    if (connected) pendingInvitation.clear(); // code abandonné
    goBack();
  };
  const backSwipe = useBackSwipe(back);
  const location = useLocation();
  // Lien reçu par email : rekonect://join-family?token=… pré-remplit le code.
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('token')?.trim() ?? '');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async () => {
    if (code.length < LENGTH) return;
    if (!connected) {
      // Il faut un compte parent : le code est gardé et repris juste après la connexion.
      pendingInvitation.save(code);
      history.push('/login');
      return;
    }
    setLoading(true);
    pendingInvitation.clear();
    setError(null);
    try {
      await api('POST', '/v1/family/invitations/accept', { token: code });
      history.replace('/parent/dashboard');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setError('Connectez-vous d’abord à votre compte parent, puis saisissez le code.');
      else setError(e instanceof Error ? e.message : 'Code invalide');
    } finally {
      setLoading(false);
    }
  };

  return (
    <IonPage><IonContent fullscreen>
      <div className="rk-app rk-screen" style={{
        minHeight: '100%', background: 'var(--rk-bg)', display: 'flex', flexDirection: 'column',
      }} {...backSwipe}>
        <div style={{ padding: 'calc(env(safe-area-inset-top) + 16px) 26px 26px' }}>
          <button onClick={back} style={{
            fontSize: 13, fontWeight: 600, color: 'var(--rk-text3)', marginBottom: 18,
          }}>← {connected ? 'Retour' : 'Connexion'}</button>
          <h1 style={{ fontSize: 27, fontWeight: 800, letterSpacing: '-.03em', margin: 0, color: 'var(--rk-text)' }}>
            Rejoindre une famille
          </h1>
          <p style={{
            fontSize: 14, color: 'var(--rk-text2)', margin: '8px 0 0',
            lineHeight: 1.55, maxWidth: '32ch',
          }}>
            Entrez le code à {LENGTH} caractères transmis par le parent administrateur.
          </p>
        </div>

        <div style={{
          flex: 1, background: 'var(--rk-surface)', borderRadius: '30px 30px 0 0',
          borderTop: '1px solid var(--rk-border)',
          padding: '32px 26px calc(40px + env(safe-area-inset-bottom))',
        }}>
          {/* Champ invisible : les cases ci-dessous sont l'affichage du code saisi */}
          <input
            ref={inputRef}
            value={code}
            onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, LENGTH))}
            autoCapitalize="characters"
            style={{ position: 'absolute', opacity: 0, pointerEvents: 'none', height: 0 }}
          />

          <div onClick={() => inputRef.current?.focus()} style={{ display: 'flex', gap: 8, marginBottom: 26 }}>
            {Array.from({ length: LENGTH }, (_, i) => {
              const char = code[i];
              return (
                <div key={i} style={{
                  flex: 1, aspectRatio: '.8', borderRadius: 14,
                  border: `1.5px solid ${char ? 'var(--rk-accent)' : 'var(--rk-border)'}`,
                  background: char ? 'var(--rk-surface)' : 'var(--rk-surface2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: 'ui-monospace,Menlo,monospace', fontSize: 24, fontWeight: 700,
                  color: 'var(--rk-text)',
                }}>{char ?? ''}</div>
              );
            })}
          </div>

          {error && (
            <div style={{
              background: 'var(--rk-raspsoft)', borderRadius: 14, padding: '12px 14px',
              fontSize: 13, color: 'var(--rk-rasp)', marginBottom: 16, lineHeight: 1.5,
            }}>{error}</div>
          )}

          <button onClick={submit} disabled={code.length < LENGTH || loading} style={{ padding: '0 14px',
            width: '100%', height: 54, borderRadius: 999,
            background: code.length >= LENGTH ? 'var(--rk-indigo)' : 'var(--rk-surface2)',
            color: code.length >= LENGTH ? 'var(--rk-indigofg)' : 'var(--rk-text3)',
            fontSize: 15, fontWeight: 700,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            opacity: loading ? .6 : 1,
          }}>
            {loading ? 'Vérification…' : connected ? 'Rejoindre' : 'Continuer'}
          </button>

          <div style={{
            textAlign: 'center', fontSize: 13, color: 'var(--rk-text3)',
            marginTop: 20, lineHeight: 1.55,
          }}>
            {connected
              ? 'Vous pourrez suivre les enfants, proposer des activités et les valider.'
              : 'Connectez-vous ensuite, ou créez votre compte parent : votre code sera gardé.'}
          </div>
        </div>
      </div>
    </IonContent></IonPage>
  );
};

/** Un nouveau lien d'invitation repart d'un formulaire neuf. */
const JoinFamilyPage: React.FC = () => <JoinFamilyForm key={useLocation().search} />;

export default JoinFamilyPage;
