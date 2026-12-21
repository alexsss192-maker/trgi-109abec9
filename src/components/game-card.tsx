import { Link } from '@tanstack/react-router';
import { Users, ThumbsUp, Gamepad2 } from 'lucide-react';
import { count, category, type Game } from '@/lib/catalog';

export function GameImage({ game, hero = false }: { game: Game; hero?: boolean }) {
  const title = (game.name || '').trim() || 'Roblox experience';
  if (game.image) {
    return (
      <img
        src={game.image}
        alt={title}
        loading={hero ? 'eager' : 'lazy'}
        fetchPriority={hero ? 'high' : 'auto'}
        referrerPolicy="no-referrer"
        onError={(e) => {
          // Hide broken CDN urls so the fallback panel can show via CSS empty state,
          // or swap to a neutral background without a layout hole.
          e.currentTarget.style.display = 'none';
          const parent = e.currentTarget.parentElement;
          if (parent && !parent.querySelector('.image-fallback')) {
            const fallback = document.createElement('div');
            fallback.className = 'image-fallback';
            fallback.innerHTML = `<span>${title.replace(/[<>&"']/g, '')}</span>`;
            parent.appendChild(fallback);
          }
        }}
      />
    );
  }
  return (
    <div className="image-fallback">
      <Gamepad2 size={40} />
      <span>{title}</span>
    </div>
  );
}

export function GameCard({ game }: { game: Game }) {
  const title = (game.name || '').trim();
  if (!title || /^roblox experience\s*\d+$/i.test(title)) return null;

  return (
    <Link className="game-card" to="/game/$slug" params={{ slug: game.slug }}>
      <div className="card-image">
        <GameImage game={game} />
        <span className="genre-label">{category(game)}</span>
      </div>
      <div className="card-info">
        <h3>{title}</h3>
        <div className="card-stats">
          <span>
            <Users size={13} />
            {count(game.playing)} <span className="playing-label">playing</span>
          </span>
          <span
            className="rating"
            title={
              game.rating === null
                ? 'Roblox rating unavailable'
                : `${game.upVotes?.toLocaleString()} likes · ${game.downVotes?.toLocaleString()} dislikes`
            }
          >
            <ThumbsUp size={13} />
            {game.rating === null ? 'N/A' : `${game.rating}%`}
          </span>
        </div>
      </div>
    </Link>
  );
}
