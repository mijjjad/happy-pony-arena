import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, ImagePlus, Info, ShieldCheck, Upload, X } from 'lucide-react';
import { api, useApi } from '../api';
import type { Match } from '../api';
import { useAuth } from '../auth';
import { formatDate, formatSeasonRange, formatDateTime } from '../format';
import { PlayerPicker } from '../components/PlayerPicker';
import { ErrorState, StatusPill, useToast } from '../components/UI';

type Slot = { username: string; kills: string; deaths: string; assists: string };

const emptySlot = (): Slot => ({ username: '', kills: '', deaths: '', assists: '' });
const emptyTeam = (): Slot[] => Array.from({ length: 3 }, emptySlot);

function toLocalInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function SubmitMatch() {
  const { season, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [teamAName, setTeamAName] = useState('Alpha');
  const [teamBName, setTeamBName] = useState('Bravo');
  const [scoreA, setScoreA] = useState('4');
  const [scoreB, setScoreB] = useState('2');
  const [teamA, setTeamA] = useState<Slot[]>(emptyTeam);
  const [teamB, setTeamB] = useState<Slot[]>(emptyTeam);
  const [playedAt, setPlayedAt] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofImage, setProofImage] = useState<string | null>(null);
  const [proofName, setProofName] = useState('');
  const [proofError, setProofError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [showStats, setShowStats] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<Match | null>(null);

  const { data: mine, reload: reloadMine } = useApi<{ matches: Match[] }>('/api/matches/mine');

  const updateSlot = (team: 'A' | 'B', index: number, patch: Partial<Slot>) => {
    const setter = team === 'A' ? setTeamA : setTeamB;
    setter((current) => current.map((slot, slotIndex) => (slotIndex === index ? { ...slot, ...patch } : slot)));
  };

  const chooseProof = (file: File | null) => {
    setProofError(null);
    if (!file) {
      setProofImage(null);
      setProofName('');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setProofError('Use a PNG, JPEG or WebP screenshot.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setProofError('Screenshot must be smaller than 6 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setProofImage(String(reader.result || ''));
      setProofName(file.name);
    };
    reader.onerror = () => setProofError('Could not read that image. Try another file.');
    reader.readAsDataURL(file);
  };

  const allSelected = [...teamA, ...teamB].map((slot) => slot.username).filter(Boolean);
  const filled = allSelected.length === 6;
  const unique = new Set(allSelected.map((name) => name.toLowerCase())).size === allSelected.length;
  const validScore = scoreA !== scoreB && Math.max(Number(scoreA), Number(scoreB)) === 4;
  const hasProof = Boolean(proofImage || proofUrl.trim());

  const canSubmit =
    Boolean(season && season.status === 'active') && filled && unique && validScore && hasProof && !submitting;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        teamAName,
        teamBName,
        scoreA: Number(scoreA),
        scoreB: Number(scoreB),
        teamA: teamA.map((slot) => ({
          username: slot.username,
          kills: Number(slot.kills) || 0,
          deaths: Number(slot.deaths) || 0,
          assists: Number(slot.assists) || 0
        })),
        teamB: teamB.map((slot) => ({
          username: slot.username,
          kills: Number(slot.kills) || 0,
          deaths: Number(slot.deaths) || 0,
          assists: Number(slot.assists) || 0
        })),
        playedAt: playedAt ? new Date(playedAt).toISOString() : undefined,
        proofUrl: proofUrl.trim() || undefined,
        proofImage: proofImage || undefined,
        notes: notes || undefined
      };
      const result = await api.post<{ match: Match }>('/api/matches', payload);
      setCreated(result.match);
      reloadMine();
      toast(`Match #${result.match.id} sent to both teams for confirmation.`);
    } catch (err) {
      const message = (err as Error).message;
      setError(message);
      toast(message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setTeamA(emptyTeam());
    setTeamB(emptyTeam());
    setScoreA('4');
    setScoreB('2');
    setProofUrl('');
    setProofImage(null);
    setProofName('');
    setProofError(null);
    setNotes('');
    setPlayedAt('');
    setCreated(null);
    setError(null);
  };

  if (created) {
    return (
      <section className="section">
        <div className="wrap wrap-narrow">
          <div className="submit-success">
            <CheckCircle2 size={28} />
            <h1>Sent to both teams</h1>
            <p>
              Match #{created.id} is waiting for the other team. Your side is already confirmed. When one player
              from the opposing team confirms, ELO and K/D are applied automatically. If the result is disputed or
              nobody confirms, it stays in the admin queue.
            </p>
            <div className="submit-success-meta mono">
              <span>{created.teamAName} {created.scoreA} – {created.scoreB} {created.teamBName}</span>
              <span>{created.seasonName}</span>
              <StatusPill status={created.status} />
            </div>
            <div className="submit-success-actions">
              <Link to={`/matches/${created.id}`} className="btn btn-primary">
                View submission <ArrowUpRight size={15} />
              </Link>
              <button type="button" className="btn btn-ghost" onClick={reset}>
                Submit another
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/ladder')}>
                Back to ladder
              </button>
            </div>
          </div>

          {mine?.matches.length ? (
            <div className="my-submissions">
              <div className="panel-label">Your recent submissions</div>
              {mine.matches.slice(0, 5).map((match) => (
                <Link key={match.id} to={`/matches/${match.id}`} className="my-submission-row">
                  <span className="mono">#{match.id}</span>
                  <span>
                    {match.teamAName} {match.scoreA} – {match.scoreB} {match.teamBName}
                  </span>
                  <span className="mono">{formatDate(match.playedAt)}</span>
                  <StatusPill status={match.status} />
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="page-head">
        <div className="wrap">
          <div className="eyebrow">Submit result</div>
          <h1 className="page-title">Put it on the record.</h1>
          <p className="page-lede">
            Pixel Gun 3D · Team Strike · 3v3. Enter both lineups, the final round score and a scoreboard screenshot.
            Your team confirms on submit; the opponent confirms once, then the result is rated automatically.
          </p>
          {season ? (
            <div className="submit-season-bar mono">
              <span>{season.name} · {formatSeasonRange(season.startAt, season.endAt)}</span>
              <StatusPill status="pending" />
              <span className="meta-label">Both-team confirmation</span>
            </div>
          ) : (
            <div className="submit-season-bar is-closed">
              <Info size={15} /> No active season is accepting results.
            </div>
          )}
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {!user ? null : null}
          {error ? <ErrorState message={error} /> : null}

          <form className="submit-form" onSubmit={submit}>
            <div className="submit-grid">
              <div className="submit-panel">
                <div className="panel-head">
                  <span className="panel-label">Match details</span>
                  <span className="mono panel-season">Team Strike · 3v3</span>
                </div>

                <div className="field-grid">
                  <label className="field">
                    <span>Team A name</span>
                    <input className="input" value={teamAName} onChange={(event) => setTeamAName(event.target.value)} maxLength={24} />
                  </label>
                  <label className="field">
                    <span>Team B name</span>
                    <input className="input" value={teamBName} onChange={(event) => setTeamBName(event.target.value)} maxLength={24} />
                  </label>
                  <label className="field">
                    <span>Team A rounds</span>
                    <select className="select" value={scoreA} onChange={(event) => setScoreA(event.target.value)}>
                      {[0, 1, 2, 3, 4].map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Team B rounds</span>
                    <select className="select" value={scoreB} onChange={(event) => setScoreB(event.target.value)}>
                      {[0, 1, 2, 3, 4].map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field field-wide">
                    <span>Match date and time (optional)</span>
                    <input
                      className="input"
                      type="datetime-local"
                      value={playedAt}
                      max={toLocalInput(new Date())}
                      onChange={(event) => setPlayedAt(event.target.value)}
                    />
                  </label>
                </div>

                <div className="score-hint mono">
                  {validScore ? (
                    <>
                      {Number(scoreA) > Number(scoreB) ? teamAName : teamBName} wins · first to 4
                    </>
                  ) : (
                    'One team must reach 4 rounds and the scores cannot tie.'
                  )}
                </div>

                <label className="toggle-row">
                  <input type="checkbox" checked={showStats} onChange={(event) => setShowStats(event.target.checked)} />
                  <span className="toggle-track" />
                  <span>
                    Add scoreboard stats
                    <em>Optional K / D / A per player. Used for MVP and career K/D.</em>
                  </span>
                </label>

                <div className="panel-head panel-head-sub">
                  <span className="panel-label">Evidence</span>
                </div>
                <div className="proof-upload">
                  <div className="proof-upload-head">
                    <span className="proof-upload-title">
                      <ImagePlus size={15} /> Scoreboard screenshot
                    </span>
                    <span className="mono proof-required">Required</span>
                  </div>
                  <input
                    id="proof-file"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(event) => {
                      chooseProof(event.target.files?.[0] || null);
                      event.target.value = '';
                    }}
                  />
                  {proofImage ? (
                    <div className="proof-preview-wrap">
                      <img src={proofImage} alt="Submitted scoreboard preview" className="proof-preview" />
                      <button
                        type="button"
                        className="proof-remove"
                        onClick={() => chooseProof(null)}
                        aria-label="Remove screenshot"
                      >
                        <X size={13} /> Remove
                      </button>
                    </div>
                  ) : (
                    <label htmlFor="proof-file" className="proof-drop">
                      <Upload size={18} />
                      <span>Choose a screenshot</span>
                      <em>PNG, JPEG or WebP · max 6 MB</em>
                    </label>
                  )}
                  {proofName ? <span className="proof-file-name mono">{proofName}</span> : null}
                  {proofError ? <span className="proof-error">{proofError}</span> : null}
                </div>
                <label className="field">
                  <span>Or paste a proof link</span>
                  <input
                    className="input"
                    value={proofUrl}
                    onChange={(event) => setProofUrl(event.target.value)}
                    placeholder="https://imgur.com/… or a clip link"
                  />
                </label>
                <label className="field">
                  <span>Notes</span>
                  <textarea
                    className="textarea"
                    rows={3}
                    maxLength={500}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Anything the other team or an admin should know."
                  />
                </label>
              </div>

              <div className="submit-panel submit-rosters">
                <div className="panel-head">
                  <span className="panel-label">Lineups</span>
                  <span className="mono panel-season">{allSelected.length}/6 players</span>
                </div>

                {(['A', 'B'] as const).map((teamKey) => {
                  const team = teamKey === 'A' ? teamA : teamB;
                  const teamName = teamKey === 'A' ? teamAName : teamBName;
                  return (
                    <div className="roster-editor" key={teamKey}>
                      <div className="roster-editor-head">
                        <span className="roster-editor-team">{teamName || `Team ${teamKey}`}</span>
                        <span className="mono meta-label">Team {teamKey}</span>
                      </div>
                      {team.map((slot, index) => {
                        const excluded = [...teamA, ...teamB]
                          .map((item, itemIndex) => ({ username: item.username, itemIndex }))
                          .filter((item) => item.itemIndex !== index + (teamKey === 'A' ? 0 : 3))
                          .map((item) => item.username)
                          .filter(Boolean);
                        return (
                          <div className={`roster-slot ${showStats ? 'has-stats' : ''}`} key={`${teamKey}-${index}`}>
                            <span className="roster-slot-index mono">P{index + 1}</span>
                            <PlayerPicker
                              value={slot.username}
                              onChange={(value) => updateSlot(teamKey, index, { username: value })}
                              exclude={excluded}
                              placeholder={`Player ${index + 1}`}
                            />
                            {showStats ? (
                              <div className="roster-slot-stats">
                                <input
                                  className="input input-mini"
                                  inputMode="numeric"
                                  placeholder="K"
                                  aria-label={`Player ${index + 1} kills`}
                                  value={slot.kills}
                                  onChange={(event) => updateSlot(teamKey, index, { kills: event.target.value.replace(/[^0-9]/g, '') })}
                                />
                                <input
                                  className="input input-mini"
                                  inputMode="numeric"
                                  placeholder="D"
                                  aria-label={`Player ${index + 1} deaths`}
                                  value={slot.deaths}
                                  onChange={(event) => updateSlot(teamKey, index, { deaths: event.target.value.replace(/[^0-9]/g, '') })}
                                />
                                <input
                                  className="input input-mini"
                                  inputMode="numeric"
                                  placeholder="A"
                                  aria-label={`Player ${index + 1} assists`}
                                  value={slot.assists}
                                  onChange={(event) => updateSlot(teamKey, index, { assists: event.target.value.replace(/[^0-9]/g, '') })}
                                />
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="submit-footer">
              <div className="submit-disclaimer">
                <ShieldCheck size={16} />
                <span>
                  Your team confirms on submit. The other team confirms once. Both confirmations + a screenshot
                  auto-apply rating and K/D. Disputes go to admin review. False reports can suspend an account.
                </span>
              </div>
              <button type="submit" className="btn btn-primary btn-lg" disabled={!canSubmit}>
                {submitting ? 'Submitting…' : 'Submit for team confirmation'}
              </button>
            </div>
          </form>

          {mine?.matches.length ? (
            <div className="my-submissions">
              <div className="panel-label">Your recent submissions</div>
              {mine.matches.slice(0, 6).map((match) => (
                <Link key={match.id} to={`/matches/${match.id}`} className="my-submission-row">
                  <span className="mono">#{match.id}</span>
                  <span>
                    {match.teamAName} {match.scoreA} – {match.scoreB} {match.teamBName}
                  </span>
                  <span className="mono">{formatDateTime(match.createdAt)}</span>
                  {match.rejectReason ? <span className="mono my-reject">{match.rejectReason}</span> : null}
                  <StatusPill status={match.status} />
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
