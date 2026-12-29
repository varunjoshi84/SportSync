import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { MatchCard } from '../components/MatchCard';
import api from '../services/api';
import { getScoresSocket } from '../services/socket';
import '../styles/matches.css';

export const LiveScores = () => {
  const [sportFilter, setSportFilter] = useState('all');
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState(new Date());
  const [socketConnected, setSocketConnected] = useState(false);

  const fetchLiveScores = useCallback(async (sport, isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      else setRefreshing(true);

      const url = sport === 'all' ? '/matches/live' : `/matches/live?sport=${sport}`;
      const res = await api.get(url);
      setMatches(res.data || []);
      setLastRefreshed(new Date());
    } catch (err) {
      console.error('Error fetching live scores:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveScores(sportFilter);
  }, [sportFilter, fetchLiveScores]);

  useEffect(() => {
    const socket = getScoresSocket();

    const joinLive = () => {
      setSocketConnected(true);
      socket.emit('subscribe:live');
    };

    const handleDisconnect = () => {
      setSocketConnected(false);
    };

    const handleScoreUpdate = (payload) => {
      const updated = payload?.match;
      if (!updated || !updated.id) return;

      setLastRefreshed(new Date());
      setMatches((prev) => {
        const matchesSport = sportFilter === 'all' || updated.sport === sportFilter;
        const isLive = updated.status === 'live';
        const idx = prev.findIndex((m) => m.id === updated.id);

        if (!isLive || !matchesSport) {
          return idx >= 0 ? prev.filter((m) => m.id !== updated.id) : prev;
        }

        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], ...updated };
          return next;
        }

        return [updated, ...prev];
      });
    };

    if (socket.connected) {
      joinLive();
    }

    socket.on('connect', joinLive);
    socket.on('disconnect', handleDisconnect);
    socket.on('score:update', handleScoreUpdate);

    return () => {
      socket.off('connect', joinLive);
      socket.off('disconnect', handleDisconnect);
      socket.off('score:update', handleScoreUpdate);
      socket.emit('unsubscribe:live');
    };
  }, [sportFilter]);

  return (
    <div className="container" style={{ padding: '40px 20px 80px' }}>
      <div className="section-header-row" style={{ marginBottom: '32px' }}>
        <div>
          <h1 className="matches-page-title" style={{ margin: 0 }}>All Live Scores</h1>
          <p
            style={{
              color: 'var(--text-muted)',
              fontSize: '0.85rem',
              marginTop: '4px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {socketConnected ? (
              <>
                <Wifi size={14} style={{ color: 'var(--accent-green)' }} />
                <span>Real-time WebSocket connected</span>
              </>
            ) : (
              <>
                <WifiOff size={14} style={{ color: 'var(--accent-yellow)' }} />
                <span>Connecting to live stream...</span>
              </>
            )}
            <span>· Last updated: {lastRefreshed.toLocaleTimeString()}</span>
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button
            className="match-card-icon-btn"
            onClick={() => fetchLiveScores(sportFilter, false)}
            title="Refresh Scores Now"
            style={{ padding: '8px 12px', gap: '6px' }}
          >
            <RefreshCw size={14} className={refreshing ? 'rotating-spinner' : ''} />
            <span style={{ fontSize: '0.85rem' }}>Refresh</span>
          </button>

          <div className="filter-btn-group">
            <button
              className={`filter-pill-btn ${sportFilter === 'all' ? 'active' : ''}`}
              onClick={() => setSportFilter('all')}
            >
              All
            </button>
            <button
              className={`filter-pill-btn ${sportFilter === 'football' ? 'active' : ''}`}
              onClick={() => setSportFilter('football')}
            >
              Football
            </button>
            <button
              className={`filter-pill-btn ${sportFilter === 'cricket' ? 'active' : ''}`}
              onClick={() => setSportFilter('cricket')}
            >
              Cricket
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-secondary)' }}>
          Loading live scores...
        </div>
      ) : matches.length > 0 ? (
        <div className="matches-grid">
          {matches.map((match) => (
            <MatchCard key={match.id} match={match} />
          ))}
        </div>
      ) : (
        <div className="empty-state">No live matches at the moment.</div>
      )}
    </div>
  );
};
