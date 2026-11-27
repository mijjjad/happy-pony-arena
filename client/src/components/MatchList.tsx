import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import type { Match } from '../api';
import { formatDateShort, signed } from '../format';
import { StatusPill } from './UI';

export function MatchList({
  matches,
  showSeason = true,
  highlightUser
}: {
  matches: Match[];
  showSeason?: boolean;
  highlightUser?: string;
}) {
  return (
    <div className="match-list">
      {matches.map((match) => {
        const selfA = highlightUser
          ? match.teamA.find((player) => player.username.toLowerCase() === highlightUser.toLowerCase())
          : undefined;
        const selfB = highlightUser
          ? match.teamB.find((player) => player.username.toLowerCase() === highlightUser.toLowerCase())
          : undefined;
        const self = selfA || selfB;
        const won = self ? (selfA ? match.winner === 'A' : match.winner === 'B') : false;

        return (
          <Link key={match.id} to={`/matches/${match.id}`} className={`match-row ${self ? 'is-self' : ''}`}>
            <div className="match-score">
              <b className={match.winner === 'A' ? 'is-win' : ''}>{match.scoreA}</b>
              <span>:</span>
              <b className={match.winner === 'B' ? 'is-win' : ''}>{match.scoreB}</b>
            </div>

            <div className="match-body">
              <div className="match-teams">
                <span className={match.winner === 'A' ? 'is-win' : ''}>{match.teamAName}</span>
                <em>vs</em>
                <span className={match.winner === 'B' ? 'is-win' : ''}>{match.teamBName}</span>
              </div>
              <div className="match-meta mono">
                {showSeason && match.seasonName ? <span>{match.seasonName}</span> : null}
                <span>{formatDateShort(match.playedAt)}</span>
                <span>{match.mvp ? `MVP ${match.mvp}` : match.mode}</span>
              </div>
            </div>

            {self ? (
              <div className={`match-self ${won ? 'is-win' : 'is-loss'}`}>
                <span className="match-self-result">{won ? 'WIN' : 'LOSS'}</span>
                {self.eloDelta !== null ? (
                  <span className="match-self-delta mono">{signed(self.eloDelta)} ELO</span>
                ) : null}
              </div>
            ) : (
              <div className="match-empty-cell" />
            )}

            {match.status !== 'verified' ? <StatusPill status={match.status} /> : null}
            <ChevronRight size={16} className="match-chevron" />
          </Link>
        );
      })}
    </div>
  );
}
