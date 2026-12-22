import type React from 'react';
import { useEffect } from 'react';
import { LoginGate } from './components/auth/LoginGate';
import { useUser } from './components/auth/user-context';
import { EffectsOverlay } from './components/effects/EffectsOverlay';
import { GameEndModal } from './components/game/GameEndModal';
import { GameTable } from './components/game/GameTable';
import { RoundSummaryModal } from './components/game/RoundSummaryModal';
import { Snowfall } from './components/holiday/Snowfall';
import { JoinRoom } from './components/lobby/JoinRoom';
import { SeatSelection } from './components/lobby/SeatSelection';
import { WaitingRoom } from './components/lobby/WaitingRoom';
import { HOLIDAY_THEME } from './holiday';
import { useGame } from './hooks/use-game';
import { preload } from './services/audio';
import { leaveGameSession, useGameStore } from './store/game-store';
import { PAGE_BACKGROUND, PAGE_COLOR } from './styles/colors';

// Leave the current game and land on the join screen. `leaveGameSession` drops
// the saved session so the fresh page doesn't reconnect straight back into the
// game we just left (sessionStorage survives the navigation).
//
// `to` exists because the two callers want opposite things from the join form.
// "Play Again" leaves a *finished* game, so '/' avoids re-prefilling a dead room
// code from a /room/:id URL. A kicked-for-idle player leaves a game that is
// still running — their seat is open and waiting, and the prefilled code is
// their fast path back in through the Replace flow, so that caller keeps it.
function leaveToLobby(to = '/') {
  leaveGameSession();
  window.location.replace(to);
}

function StatusScreen({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: PAGE_BACKGROUND,
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <div
          style={{ fontSize: '24px', marginBottom: '8px', color: '#ffffff' }}
        >
          {title}
        </div>
        <div style={{ color: 'rgba(255,255,255,0.5)' }}>{subtitle}</div>
      </div>
    </div>
  );
}

function LobbyScreen({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: '100vh',
        background: PAGE_BACKGROUND,
        // Contains the snow's negative z-index: above this background, below
        // the content
        isolation: 'isolate',
      }}
    >
      {HOLIDAY_THEME && <Snowfall />}
      {children}
    </div>
  );
}

function AppInner() {
  const user = useUser();
  const {
    connected,
    roomId,
    myPosition,
    gameState,
    myHand,
    cardsRevealed,
    roundSummary,
    roundEffects,
    scoreHistory,
    gameEnded,
    gameSummary,
    teamNameReveal,
    clearTeamNameReveal,
    error,
    createRoom,
    joinRoom,
    setReady,
    makeBid,
    playCard,
    leaveRoom,
    changeSeat,
    openSeat,
    selectSeat,
    kickIdle,
    kickedForIdle,
    restoringSession,
    availableSeats,
    seatSelectRoomId,
    clearRoundSummary,
    clearRoundEffects,
    revealCards,
  } = useGame();

  useEffect(() => {
    void preload('bowling-strike', '/audio/bowling-strike.mp3');
    void preload('victory-fanfare', '/audio/victory-fanfare.mp3');
  }, []);

  // Dev helper: trigger effects from browser console
  // Usage: __triggerEffect('bowling-strike') or __triggerEffect('fake-victory', 'team2')
  useEffect(() => {
    if (!import.meta.env.DEV) return;

    const trigger = (effectId: string, teamId: 'team1' | 'team2' = 'team1') => {
      useGameStore.getState().setRoundEffects([{ id: effectId, teamId }]);
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__triggerEffect = trigger;
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).__triggerEffect;
    };
  }, []);

  // Get room ID from URL if present (uppercase for consistency)
  const urlRoomId = /\/room\/([A-Z0-9]+)/i
    .exec(window.location.pathname)?.[1]
    ?.toUpperCase();

  // Kicked for inactivity — check before !connected so the disconnect
  // that follows the kick doesn't mask this screen with "Connecting..."
  if (kickedForIdle) {
    return (
      <div
        style={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: PAGE_BACKGROUND,
        }}
      >
        <div
          style={{
            textAlign: 'center',
            color: '#fff',
            maxWidth: '400px',
            padding: '32px',
          }}
        >
          <div
            style={{ fontSize: '24px', fontWeight: 600, marginBottom: '12px' }}
          >
            Removed for Inactivity
          </div>
          <div style={{ color: 'rgba(255,255,255,0.7)', marginBottom: '24px' }}>
            You were removed from the game because you did not act within the
            time limit. Your seat has been opened for another player.
          </div>
          <button
            onClick={() => leaveToLobby(roomId ? `/room/${roomId}` : '/')}
            style={{
              padding: '10px 24px',
              fontSize: '16px',
              fontWeight: 600,
              backgroundColor: '#fff',
              color: PAGE_COLOR,
              border: 'none',
              borderRadius: '8px',
              cursor: 'pointer',
            }}
          >
            Return to Lobby
          </button>
        </div>
      </div>
    );
  }

  if (!connected) {
    return <StatusScreen title="Connecting..." subtitle="Please wait" />;
  }

  // A saved session from a previous page load is being reattached. Without this
  // the lobby would flash between `connected` flipping true and the server's
  // reconnect:success landing — see the reconnect:success handler in use-game.
  if (restoringSession) {
    return (
      <StatusScreen title="Rejoining game..." subtitle="Restoring your seat" />
    );
  }

  // Error toast
  const errorToast = error && (
    <div
      style={{
        position: 'fixed',
        top: '20px',
        left: '50%',
        transform: 'translateX(-50%)',
        backgroundColor: '#dc2626',
        color: '#fff',
        padding: '12px 24px',
        borderRadius: '8px',
        zIndex: 2000,
        boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
      }}
    >
      {error}
    </div>
  );

  // Seat selection for joining an in-progress game
  if (availableSeats && seatSelectRoomId) {
    const nickname =
      useGameStore.getState().nickname || user?.displayName || 'Player';
    return (
      <>
        {errorToast}
        <SeatSelection
          roomId={seatSelectRoomId}
          seats={availableSeats}
          nickname={nickname}
          onSelectSeat={selectSeat}
        />
      </>
    );
  }

  // No room yet - show join/create
  if (!roomId || !gameState) {
    return (
      <LobbyScreen>
        {errorToast}
        <JoinRoom
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
          initialRoomId={urlRoomId}
          initialNickname={user?.displayName}
        />
      </LobbyScreen>
    );
  }

  // Waiting room
  if (gameState.phase === 'waiting' && myPosition !== null) {
    return (
      <LobbyScreen>
        {errorToast}
        <WaitingRoom
          roomId={roomId}
          gameState={gameState}
          myPosition={myPosition}
          onReady={setReady}
          onLeave={leaveRoom}
          onChangeSeat={changeSeat}
        />
      </LobbyScreen>
    );
  }

  // Game in progress
  if (myPosition !== null) {
    const myPlayer = gameState.players.find((p) => p.position === myPosition);
    const myTeam = myPlayer?.team || 'team1';

    return (
      <>
        {errorToast}

        <GameTable
          gameState={gameState}
          myPosition={myPosition}
          myHand={myHand}
          cardsRevealed={cardsRevealed}
          scoreHistory={scoreHistory}
          onPlayCard={playCard}
          onBid={makeBid}
          onRevealCards={revealCards}
          onOpenSeat={openSeat}
          onKickIdle={kickIdle}
          teamNameReveal={teamNameReveal}
          onDismissTeamNames={clearTeamNameReveal}
        />

        {roundEffects.length > 0 && (
          <EffectsOverlay
            effects={roundEffects}
            gameState={gameState}
            onAllComplete={clearRoundEffects}
          />
        )}

        {roundSummary && (
          <RoundSummaryModal
            summary={roundSummary}
            scores={gameState.scores}
            teamNames={gameState.teamNames}
            onClose={clearRoundSummary}
          />
        )}

        {gameEnded && (
          <GameEndModal
            winner={gameEnded.winner}
            scores={gameEnded.scores}
            scoreHistory={gameEnded.scoreHistory}
            winningScore={gameState.winningScore}
            myTeam={myTeam}
            teamNames={gameEnded.teamNames}
            gameSummary={gameSummary}
            onNewGame={() => leaveToLobby()}
          />
        )}
      </>
    );
  }

  // Fallback
  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      Loading...
    </div>
  );
}

export function App() {
  return (
    <LoginGate>
      <AppInner />
    </LoginGate>
  );
}
