import { Vector3 } from 'three';
import { elevation, lanes, relativeToStop, stops } from './port.js';
import { ease } from './combat.js';
import { dangerFlight } from './rounds.js';

export const offsets = [0, -1.65, 1.65, 3.15];
export const callsigns = ['P1', 'P2', 'P3', 'P4'];
export function player() {
	return {
		active: false,
		used: false,
		name: '',
		life: 3,
		ammo: 12,
		score: 0,
		cover: false,
		inverse: false,
		reload: 0,
		posture: 0,
		shots: 0,
	};
}
export type Player = ReturnType<typeof player>;
export type Phase = 'ready' | 'play' | 'move' | 'clear' | 'over';
export function initial() {
	const players = callsigns.map(player);
	players[0].active = players[0].used = true;
	return {
		phase: 'ready' as Phase,
		round: 0,
		stage: 0,
		wave: 0,
		waves: 1,
		elapsed: 0,
		move: 0,
		timer: 45,
		attack: 4,
		attacker: -1,
		victim: 0,
		bullet: null as null | { from: number; to: number; impact: number },
		players,
		dead: [false, false, false, false, false],
		duck: [0, 0, 0, 0, 0],
	};
}
export type Match = ReturnType<typeof initial>;
export function spot(stage: number, i: number, elapsed: number) {
	const [x, d, delay] = lanes[stage][i];
	const entry = ease((elapsed - delay) / 0.78);
	const distance = d + 0.9 + 2.45 * (1 - entry);
	const lateral = x + (1 - entry) * (i % 2 ? 1 : -1) * 0.83;
	const point = relativeToStop(stage, lateral, -distance);
	point.y = elevation(stage, i);
	return { point, distance, lateral };
}
export function startMatch(s: Match) {
	const players = s.players.map((p) => ({
		...player(),
		active: p.active,
		used: p.active,
		name: p.name,
		inverse: p.inverse,
	}));
	Object.assign(s, initial(), { players, round: s.round + 1 });
	enter(s);
}
function enter(s: Match) {
	s.waves = 1 + Math.floor(s.players.filter((p) => p.active && p.life).length / 2);
	s.wave = 0;
	s.timer = 45;
	s.move = 0;
	for (const p of s.players) {
		p.ammo = 12;
		p.reload = p.posture = 0;
		p.cover = p.inverse;
	}
	deploy(s);
}
function deploy(s: Match) {
	s.dead.fill(false);
	s.duck.fill(0);
	s.elapsed = 0;
	s.attack = 4;
	s.attacker = -1;
	s.bullet = null;
	s.phase = 'play';
}
export function alive(s: Match, i: number) {
	return s.players[i]?.active && s.players[i].life > 0;
}
export function setCover(s: Match, i: number, cover: boolean) {
	if (!alive(s, i) || s.phase !== 'play') return;
	const p = s.players[i];
	p.cover = cover;
	if (!cover) p.reload = 0;
}
// Only the host accepts aim directions. The origin, target and damage are reconstructed locally.
export function fire(s: Match, i: number, direction: unknown) {
	const p = s.players[i];
	if (!alive(s, i) || s.phase !== 'play' || p.cover || p.posture > 0.32 || !p.ammo || !s.elapsed) return;
	if (!Array.isArray(direction) || direction.length !== 3 || !direction.every(Number.isFinite)) return;
	const aim = new Vector3().fromArray(direction);
	if (Math.abs(aim.length() - 1) > 0.01) return;
	const yaw = stops[s.stage].yaw;
	if (aim.dot(new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))) < 0.18) return;
	const origin = relativeToStop(s.stage, offsets[i], 0);
	origin.y = 1.73;
	p.ammo--;
	p.shots++;
	let best = 0.027,
		chosen = -1;
	for (let k = 0; k < 5; k++) {
		const [, depth, delay] = lanes[s.stage][k];
		if (s.dead[k] || s.elapsed < delay) continue;
		const { point, distance } = spot(s.stage, k, s.elapsed);
		for (const y of [1.1, 1.34, 1.6, 1.73]) {
			const v = point.clone();
			v.y += y - 0.8 * s.duck[k];
			if (origin.y + ((v.y - origin.y) * depth) / distance < 0.92 + point.y) continue;
			v.sub(origin);
			const error = v.angleTo(aim) - Math.atan(0.16 / v.length());
			if (error < best) {
				best = error;
				chosen = k;
			}
		}
	}
	if (chosen >= 0) {
		s.dead[chosen] = true;
		p.score += 100;
		if (s.attacker === chosen) {
			s.attacker = -1;
			s.attack = s.elapsed + 3;
		}
	}
	return chosen;
}
export function tick(s: Match, dt: number) {
	if (s.phase === 'move') {
		s.move += dt;
		if (s.move > (s.stage === 2 ? 1.65 : 3.25)) {
			if (s.stage === 2) s.phase = 'clear';
			else {
				s.stage++;
				enter(s);
			}
		}
		return;
	}
	if (s.phase !== 'play') return;
	s.elapsed += dt;
	s.timer -= dt;
	for (const p of s.players) {
		if (!p.active || !p.life) continue;
		p.posture = Math.min(1, Math.max(0, p.posture + dt * (p.cover ? 4.75 : -4.2)));
		if (p.cover && p.ammo < 12 && (p.reload += dt) >= 0.52) p.ammo = 12;
		if (s.timer <= 0) p.life--;
	}
	if (s.timer <= 0) s.timer = 30;
	if (s.bullet && s.elapsed >= s.bullet.impact) {
		const p = s.players[s.bullet.to];
		if (p.active && p.life && !p.cover) p.life--;
		s.bullet = null;
	}
	if (!s.players.some((p) => p.active && p.life)) {
		s.phase = 'over';
		s.bullet = null;
		return;
	}
	if (!s.bullet && s.dead.every(Boolean)) {
		if (s.wave + 1 < s.waves) {
			s.wave++;
			deploy(s);
			return;
		}
		s.phase = 'move';
		s.move = 0;
		return;
	}
	for (let i = 0; i < 5; i++) {
		const age = s.elapsed - lanes[s.stage][i][2],
			cycle = (age + i * 0.79) % 4.7;
		const retreat = !s.dead[i] && i !== s.attacker && age > 1 && cycle > 3.1 && cycle < 4.35;
		s.duck[i] = Math.max(0, Math.min(1, s.duck[i] + dt * (retreat ? 3.9 : -3.25)));
	}
	if (s.bullet) return;
	if (s.attacker >= 0 && !alive(s, s.victim)) {
		s.attacker = -1;
		s.attack = s.elapsed + 1.6;
	}
	if (s.attacker < 0 && s.elapsed >= s.attack - dangerFlight - 0.65) {
		s.attacker = s.dead.findIndex(
			(dead, i) => !dead && s.duck[i] < 0.76 && s.elapsed > lanes[s.stage][i][2] + 0.78,
		);
		while (!alive(s, s.victim)) s.victim = (s.victim + 1) % 4;
	}
	if (s.attacker >= 0 && s.elapsed >= s.attack - dangerFlight) {
		s.bullet = { from: s.attacker, to: s.victim, impact: s.elapsed + dangerFlight };
		s.attacker = -1;
		s.victim = (s.victim + 1) % 4;
		s.attack = s.elapsed + dangerFlight + 2.8 - s.stage * 0.32;
	}
}
