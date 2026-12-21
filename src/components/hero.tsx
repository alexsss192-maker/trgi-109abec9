import { Link } from '@tanstack/react-router';
import { ArrowRight, Users, ThumbsUp, Pause, Play, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { category, count, type Game } from '@/lib/catalog';
import { GameImage } from './game-card';

function isFeatureable(game: Game): boolean {
  const name = (game.name || '').trim();
  if (!name) return false;
  if (/^roblox experience\s*\d+$/i.test(name)) return false;
  if (/^untitled/i.test(name)) return false;
  return true;
}

export function Hero({ games }: { games: Game[] }) {
  const featured = games.filter(isFeatureable).slice(0, 4);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(true);

  useEffect(() => {
    setPaused(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);

  useEffect(() => {
    if (paused || featured.length < 2) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % featured.length), 8000);
    return () => clearInterval(timer);
  }, [paused, featured.length]);

  const game = featured[index] ?? featured[0];

  if (!game) {
    return (
      <section className="hero empty-hero">
        <div className="hero-copy">
          <span className="eyebrow">THE ROBLOX GAME INDEX</span>
          <h1>
            A world of games.
            <br />
            Your next adventure.
          </h1>
          <p>
            Discover real Roblox experiences. Featured games will appear as soon as the catalog is available.
          </p>
          <Link className="primary-button" to="/discover">
            Browse the index <ArrowRight size={17} />
          </Link>
        </div>
      </section>
    );
  }

  const blurb = game.description.split('\n').find((s) => s.trim())?.slice(0, 205) ?? '';

  return (
    <section className="hero">
      <div className="hero-art" key={game.id}>
        <GameImage game={game} hero />
      </div>
      <div className="hero-shade" />
      <div className="hero-copy">
        <div className="featured-label">
          <span />
          IN THE SPOTLIGHT <span className="featured-separator">/</span> {category(game)}
        </div>
        <h1>{game.name}</h1>
        {blurb ? <p>{blurb}</p> : null}
        <div className="hero-stats">
          <span>
            <span className="live-dot" />
            <strong>{count(game.playing)}</strong> playing now
          </span>
          <span>
            <ThumbsUp size={16} />
            <strong>{game.rating === null ? 'N/A' : `${game.rating}%`}</strong> Roblox likes
          </span>
        </div>
        <Link className="primary-button" to="/game/$slug" params={{ slug: game.slug }}>
          View game <ArrowRight size={17} />
        </Link>
      </div>
      <div className="hero-bottom">
        <div className="hero-dots">
          {featured.map((g, i) => (
            <button
              key={g.id}
              type="button"
              aria-label={`Feature ${g.name}`}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className={i === index ? 'selected' : ''}
            />
          ))}
          <button
            className="pause-button"
            type="button"
            aria-label={paused ? 'Resume featured rotation' : 'Pause featured rotation'}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play size={12} /> : <Pause size={12} />}
          </button>
        </div>
        <span className="hero-number">
          0{index + 1}
          <span> / 0{featured.length}</span>
          <button
            type="button"
            aria-label="Next featured game"
            onClick={() => setIndex((i) => (i + 1) % featured.length)}
          >
            <ChevronRight size={18} />
          </button>
        </span>
        <div className="hero-caption">
          <Users size={14} /> Find your next favorite.
        </div>
      </div>
    </section>
  );
}
