export type Game = { id: number; placeId: number; name: string; slug: string; description: string; playing: number; visits: number; genre: string; subgenre: string; image: string | null; rating: number | null; upVotes: number | null; downVotes: number | null; updated: string; maxPlayers: number };
export type Catalog = { games: Game[]; totalCount?: number; fetchedAt: string | null; error: string | null; stale: boolean };
export type Filters = { q?: string; genre?: string; sort?: string; players?: string; rating?: string; page?: number };
export const collections = [
 { slug: 'horror', title: 'Keep the lights on.', name: 'Best Roblox Horror Games', description: 'Atmospheric worlds, unexpected scares, and a little courage. Explore horror experiences in the index.', genre: 'Horror', icon: 'ghost' },
 { slug: 'roleplay', title: 'A whole new life.', name: 'Most Popular Roleplay Games', description: 'Find your people, build your story, and make yourself at home in Roblox roleplay worlds.', genre: 'Roleplay', icon: 'home' },
 { slug: 'friends', title: 'Better together.', name: 'Best Games to Play With Friends', description: 'Multiplayer experiences with room for your crew. Selected from games supporting multiple players.', genre: '', icon: 'users' },
 { slug: 'underrated', title: 'Your next hidden gem.', name: 'Underrated Roblox Games', description: 'Highly liked experiences with fewer than 10,000 current players. Discover something beyond the biggest names.', genre: '', icon: 'gem' },
 { slug: 'simulator', title: 'Start small. Go big.', name: 'Top Simulator Games', description: 'Build, collect, and grow in simulator experiences from the Roblox catalog.', genre: 'Simulation', icon: 'sparkles' },
];
export function slugify(name: string) { return name.toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'experience'; }
export function count(n: number) { return Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n); }
export function category(g: Game) {
 const t = `${g.genre} ${g.subgenre} ${g.name} ${g.description}`.toLowerCase();
 if (/horror|scary|fright|nightmare/.test(t)) return 'Horror';
 if (/roleplay|role play|roleplaying/.test(t)) return 'Roleplay';
 if (/simulat/.test(t)) return 'Simulation';
 if (/obby|platformer/.test(t)) return 'Obby';
 if (/rpg|adventure/.test(t)) return 'Adventure';
 if (/shooter|combat|battleground|action|fighting/.test(t)) return 'Action';
 return g.genre || 'Other';
}
function distance(a: string, b: string) {
 const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
 for (let i=1;i<=a.length;i++) for(let j=1;j<=b.length;j++) {
 const row=rows[i]; if(!row) continue;
 row[j]=Math.min((rows[i-1]?.[j]??0)+1,(row[j-1]??0)+1,(rows[i-1]?.[j-1]??0)+(a[i-1]===b[j-1]?0:1));
 if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1]) row[j]=Math.min(row[j]??0,(rows[i-2]?.[j-2]??0)+1);
 } return rows[a.length]?.[b.length]??99;
}
export function filterGames(games: Game[], f: Filters = {}) {
 const q=(f.q??'').toLowerCase().trim();
 let result=games.filter(g=> (!f.genre||category(g)===f.genre) && (!f.players||g.playing>=Number(f.players)) && (!f.rating||(g.rating!==null&&g.rating>=Number(f.rating))));
 if(q) {
 const similar=q.match(/(?:similar to|like)\s+(.+)/)?.[1];
 if(similar) { const target=games.find(g=>g.name.toLowerCase().includes(similar)); result=target?result.filter(g=>g.id!==target.id&&category(g)===category(target)):[]; }
 else {
 const intent=/scary|horror|fright/.test(q)?'Horror':/simulator|simulation/.test(q)?'Simulation':/relaxing|relax|roleplay/.test(q)?'Roleplay':null;
 if(intent) result=result.filter(g=>category(g)===intent);
 else { const words=q.split(/\s+/).filter(w=>!['games','game','roblox','popular','to','play','with','friends','best','the','a','and'].includes(w));
 result=result.filter(g=>words.every(w=>`${g.name} ${g.genre} ${g.subgenre} ${g.description}`.toLowerCase().includes(w)||g.name.toLowerCase().split(/\W+/).some(n=>w.length>=4&&distance(w,n)<=1)));
 }
 if(/friends/.test(q)) result=result.filter(g=>g.maxPlayers>1);
 }
 }
 return [...result].sort((a,b)=> f.sort==='rating'?(b.rating??-1)-(a.rating??-1):f.sort==='updated'?Date.parse(b.updated)-Date.parse(a.updated):f.sort==='visits'?b.visits-a.visits:b.playing-a.playing);
}
export function collectionGames(games: Game[], slug: string) {
 if(slug==='friends') return filterGames(games.filter(g=>g.maxPlayers>1));
 if(slug==='underrated') return filterGames(games.filter(g=>g.playing<10000&&(g.rating??0)>=85),{sort:'rating'});
 const c=collections.find(c=>c.slug===slug); return c?filterGames(games,{genre:c.genre}):[];
}
export function metadata(title: string, description: string, image?: string | null) { return [ { title }, { name:'description',content:description }, { property:'og:title',content:title }, { property:'og:description',content:description }, { property:'og:type',content:'website' }, { name:'twitter:card',content:'summary_large_image' }, ...(image?[{property:'og:image',content:image},{name:'twitter:image',content:image}]:[]) ]; }
