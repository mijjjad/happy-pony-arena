import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Crown, ExternalLink, ShieldCheck, X } from 'lucide-react';
import { api, useApi } from '../api';
import type { Match, MatchPlayer } from '../api';
import { useAuth } from '../auth';
import { formatDateTime, signed } from '../format';
import { ErrorState, Skeleton, StatusPill, useToast } from '../components/UI';
import { VoxelAvatar } from '../components/Voxel';

function TeamRoster({ players, teamName, won }: { players: MatchPlayer[]; teamName: string; won: boolean }) {
  const kills = players.reduce((sum, player) => sum + player.kills, 0);
  const hasStats = players.some((player) => player.kills + player.deaths + player.assists > 0);
  return (
    <div className={`roster ${won ? 'roster-win' : ''}`}>
      <div className="roster-head">
        <span className="roster-name">{teamName}</span>
        <span className="roster-kills mono">{hasStats ? `${kills} KILLS` : 'STATS NOT ENTERED'}</span>
      </div>
      <div className="roster-table">
        <div className="roster-row roster-row-head mono">
          <span>Player</span>
          <span className="roster-stat">K</span>
          <span className="roster-stat">D</span>
          <span className="roster-stat">A</span>
          <span className="roster-delta">ELO</span>
        </div>
        {players.map((player) => (
          <div className={`roster-row ${player.mvp ? 'is-mvp' : ''}`} key={player.userId}>
            <Link to={`/players/${player.username}`} className="roster-player">
              <VoxelAvatar username={player.username} size={28} />
              <span className="roster-player-name">{player.username}</span>
              {player.mvp ? (
                <span className="roster-mvp" aria-label="Match MVP">
                  <Crown size={12} />
                </span>
              ) : null}
            </Link>
            <span className="roster-stat mono">{hasStats ? player.kills : '—'}</span>
            <span className="roster-stat mono">{hasStats ? player.deaths : '—'}</span>
            <span className="roster-stat mono">{hasStats ? player.assists : '—'}</span>
            <span className={`roster-delta mono ${player.eloDelta && player.eloDelta > 0 ? 'is-up' : player.eloDelta && player.eloDelta < 0 ? 'is-down' : ''}`}>
              {player.eloDelta === null ? '—' : signed(player.eloDelta)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MatchDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ match: Match }>(id ? `/api/matches/${id}` : null);
  const [confirming, setConfirming] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');

  if (loading) {
    return (
      <section className="section">
        <div className="wrap">
          <Skeleton height={300} />
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="section">
        <div className="wrap">
          <ErrorState message={error || 'Match not found.'} />
        </div>
      </section>
    );
  }

  const match = data.match;
  const teamAWon = match.winner === 'A';
  const myPlayer =
    user == null
      ? null
      : [
          ...match.teamA.map((player) => ({ ...player, team: 'A' as const })),
          ...match.teamB.map((player) => ({ ...player, team: 'B' as const }))
        ].find((player) => player.userId === user.id) || null;
  const myTeam = myPlayer?.team || null;
  const myTeamConfirmed = myTeam === 'A' ? Boolean(match.confirmAAt) : myTeam === 'B' ? Boolean(match.confirmBAt) : false;
  const bothConfirmed = Boolean(match.confirmAAt && match.confirmBAt);
  const canConfirm = match.status === 'pending' && Boolean(myPlayer) && !myTeamConfirmed && !match.disputedAt;

  const confirmResult = async (decision: 'confirm' | 'dispute') => {
    if (!id || confirming) return;
    setConfirming(true);
    try {
      const result = await api.post<{ autoVerified?: boolean; needsReview?: boolean; message?: string }>(
        `/api/matches/${id}/confirm`,
        { decision, reason: decision === 'dispute' ? disputeReason : undefined }
      );
      if (decision === 'dispute') {
        toast('Dispute sent to the admin queue.');
        setDisputeOpen(false);
      } else if (result.autoVerified) {
        toast('Both teams confirmed. Rating and K/D applied.');
      } else {
        toast(result.message || 'Confirmation saved. Waiting for the other team.');
      }
      reload();
    } catch (err) {
      toast((err as Error).message, 'error');
      reload();
    } finally {
      setConfirming(false);
    }
  };

  return (
    <>
      <section className="match-hero">
        <div className="wrap">
          <Link to="/matches" className="back-link mono">
            <ArrowLeft size={14} /> Match archive
          </Link>

          {match.status !== 'verified' ? (
            <div className={`match-status-banner match-status-${match.status} ${match.disputedAt ? 'is-disputed' : ''}`}>
              <StatusPill status={match.status} />
              <span>
                {match.status === 'pending'
                  ? match.disputedAt
                    ? `This result is disputed: ${match.disputeReason || 'a player disputed the score.'} An admin will review it.`
                    : bothConfirmed
                      ? 'Both teams confirmed. Waiting for the result to be rated.'
                      : myTeamConfirmed
                        ? 'Your team confirmed. Waiting for one player from the other team.'
                        : 'Waiting for both teams to confirm. No rating has been applied yet.'
                  : `This result was rejected. ${match.rejectReason || ''}`}
              </span>
            </div>
          ) : null}

          {match.status === 'pending' ? (
            <div className={`confirm-card ${match.disputedAt ? 'is-disputed' : ''}`}>
              <div className="confirm-copy">
                <ShieldCheck size={20} />
                <div>
                  <strong>{match.disputedAt ? 'Disputed result' : 'Confirm this result'}</strong>
                  <p>
                    {match.disputedAt
                      ? 'The admin queue has it. No rating will move until a human resolves the dispute.'
                      : 'Both teams confirm the score and K/D. When the second team confirms, ELO and career stats apply automatically.'}
                  </p>
                </div>
              </div>
              {match.disputedAt ? (
                <span className="confirm-state is-disputed">
                  <AlertTriangle size={14} /> Admin review
                </span>
              ) : myPlayer ? (
                <div className="confirm-actions">
                  {myTeamConfirmed ? (
                    <span className="confirm-state">
                      <CheckCircle2 size={14} /> Your Team {myTeam} confirmed
                      {myTeam === 'A' && match.confirmAAt ? ` · ${formatDateTime(match.confirmAAt)}` : ''}
                      {myTeam === 'B' && match.confirmBAt ? ` · ${formatDateTime(match.confirmBAt)}` : ''}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!canConfirm || confirming}
                      onClick={() => confirmResult('confirm')}
                    >
                      <CheckCircle2 size={14} /> {confirming ? 'Saving…' : `Confirm Team ${myTeam} result`}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-danger"
                    disabled={confirming}
                    onClick={() => setDisputeOpen((value) => !value)}
                  >
                    <X size={13} /> Dispute
                  </button>
                </div>
              ) : (
                <span className="confirm-state">Only the six listed players can confirm.</span>
              )}
              {disputeOpen ? (
                <div className="confirm-dispute">
                  <textarea
                    className="textarea"
                    rows={2}
                    maxLength={300}
                    value={disputeReason}
                    onChange={(event) => setDisputeReason(event.target.value)}
                    placeholder="Why is this result wrong? Score, lineup or K/D."
                  />
                  <div className="confirm-dispute-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={confirming || !disputeReason.trim()}
                      onClick={() => confirmResult('dispute')}
                    >
                      Send dispute
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDisputeOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="match-hero-grid">
            <div className={`match-hero-team ${teamAWon ? 'is-winner' : ''}`}>
              <span className="match-hero-team-name">{match.teamAName}</span>
              <span className="match-hero-team-label mono">Team A</span>
              <div className="match-hero-avatars">
                {match.teamA.map((player) => (
                  <VoxelAvatar key={player.userId} username={player.username} size={30} />
                ))}
              </div>
            </div>

            <div className="match-hero-score">
              <div className="match-score-line">
                <span className={teamAWon ? 'is-win' : ''}>{match.scoreA}</span>
                <em>:</em>
                <span className={!teamAWon ? 'is-win' : ''}>{match.scoreB}</span>
              </div>
              <div className="match-hero-meta mono">
                <span>Match #{match.id}</span>
                <span>{match.seasonName}</span>
                <span>{match.mode}</span>
              </div>
              <div className="match-hero-date mono">{formatDateTime(match.playedAt)}</div>
            </div>

            <div className={`match-hero-team is-right ${!teamAWon ? 'is-winner' : ''}`}>
              <span className="match-hero-team-name">{match.teamBName}</span>
              <span className="match-hero-team-label mono">Team B</span>
              <div className="match-hero-avatars">
                {match.teamB.map((player) => (
                  <VoxelAvatar key={player.userId} username={player.username} size={30} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          <div className="match-detail-grid">
            <TeamRoster players={match.teamA} teamName={match.teamAName} won={teamAWon} />
            <TeamRoster players={match.teamB} teamName={match.teamBName} won={!teamAWon} />
          </div>

          <div className="match-meta-grid">
            <div className="match-meta-block">
              <span className="panel-label">Verification</span>
              <div className="match-meta-row">
                <span className="meta-label">Status</span>
                <StatusPill status={match.status} />
              </div>
              <div className="match-meta-row">
                <span className="meta-label">Submitted by</span>
                <span className="mono">{match.submittedBy || '—'}</span>
              </div>
              <div className="match-meta-row">
                <span className="meta-label">Reviewed by</span>
                <span className="mono">{match.autoVerified ? 'Both teams' : match.reviewedBy || '—'}</span>
              </div>
              {match.confirmAAt || match.confirmBAt ? (
                <div className="match-meta-row">
                  <span className="meta-label">Confirmed</span>
                  <span className="mono">
                    A {match.confirmAAt ? 'yes' : 'pending'} · B {match.confirmBAt ? 'yes' : 'pending'}
                  </span>
                </div>
              ) : null}
              {match.reviewedAt ? (
                <div className="match-meta-row">
                  <span className="meta-label">Reviewed</span>
                  <span className="mono">{formatDateTime(match.reviewedAt)}</span>
                </div>
              ) : null}
            </div>

            <div className="match-meta-block">
              <span className="panel-label">Evidence</span>
              {match.proofImageUrl ? (
                <a href={match.proofImageUrl} target="_blank" rel="noreferrer" className="match-proof-link">
                  <img src={match.proofImageUrl} alt="Submitted scoreboard" className="match-proof-image" />
                  <span className="text-link">
                    Open full screenshot <ExternalLink size={13} />
                  </span>
                </a>
              ) : null}
              {match.proofUrl ? (
                <a href={match.proofUrl} target="_blank" rel="noreferrer" className="text-link">
                  Open submitted proof link <ExternalLink size={13} />
                </a>
              ) : null}
              {!match.proofImageUrl && !match.proofUrl ? (
                <span className="meta-label">No proof attached</span>
              ) : null}
              {match.notes ? <p className="match-notes">{match.notes}</p> : null}
            </div>

            <div className="match-meta-block">
              <span className="panel-label">Rated players</span>
              <div className="match-meta-row">
                <span className="meta-label">MVP</span>
                <span className="mono">{match.mvp || '—'}</span>
              </div>
              <div className="match-meta-row">
                <span className="meta-label">Season</span>
                {match.seasonId ? (
                  <Link to={`/seasons/${match.seasonId}`} className="mono match-inline-link">
                    {match.seasonName}
                  </Link>
                ) : (
                  <span className="mono">—</span>
                )}
              </div>
              <div className="match-meta-row">
                <span className="meta-label">Source</span>
                <span className="mono">
                  {match.source === 'demo'
                    ? 'Demo fixture'
                    : match.source === 'simulation'
                      ? 'Admin test'
                      : match.source === 'manual'
                        ? 'Player submission'
                        : match.source}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
