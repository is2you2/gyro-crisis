import { initial, alive, fire, setCover, type Match } from './match.js';
import { Session, type ConnectionState } from './session.js';
import type { EventMessage } from '../../works/remote-play-sdk.js';

type UI = {
	status: (state: ConnectionState, message?: string) => void;
	invite: (url: string, qr: string) => void;
	focus: (open: boolean) => void;
	orientation: (event: EventMessage) => void;
	receive: (state: Match, slot: number) => void;
	notice: (message: string) => void;
};
const label = (name: unknown) => (typeof name === 'string' ? name.trim().slice(0, 24) : '');
export class Party {
	session: Session;
	private slots = new Map<string, number>();
	private names = new Map<string, string>();
	private lastChat = new Map<string, number>();
	private lastShot = new Map<string, number>();
	private lastSync = 0;
	private ui: UI;
	state = initial();
	constructor(ui: UI) {
		this.ui = ui;
		this.session = new Session({
			...ui,
			name: (id, name) => {
				this.names.set(id, label(name));
				const i = id === 'self' ? 0 : this.slots.get(id);
				if (!this.session.guest && i !== undefined && i >= 0) this.state.players[i].name = label(name);
			},
			open: (id) => {
				if (this.session.guest) return;
				this.slots.set(id, -1);
				this.sync(0, true);
			},
			close: (id) => {
				const i = this.slots.get(id);
				if (i !== undefined && i >= 1) {
					const p = this.state.players[i];
					p.active = false;
					p.cover = true;
					p.name = '';
				}
				this.slots.delete(id);
				this.names.delete(id);
				this.lastChat.delete(id);
				this.lastShot.delete(id);
			},
			packet: (id, m) => this.packet(id, m),
		});
	}
	sync(now: number, force = false) {
		if (!this.slots.size || (!force && now - this.lastSync < 50)) return;
		this.lastSync = now;
		for (const [id, slot] of this.slots) {
			this.session.send({ type: 'state', state: this.state, slot }, id, !force);
		}
	}
	private packet(id: string, data: unknown) {
		if (!data || typeof data !== 'object') return;
		const m = data as Record<string, unknown>;
		if (this.session.guest) {
			if (id === 'self') {
				if (m.type === 'chat') this.session.send({ type: 'chat', text: m.text });
				return;
			}
			if (m.type === 'state') {
				const s = m.state as Match;
				if (!s || !Array.isArray(s.players) || s.players.length !== 4 || !Number.isInteger(m.slot))
					return;
				this.state = s;
				this.ui.receive(s, Number(m.slot));
			}
			if (m.type === 'notice' && typeof m.text === 'string') this.ui.notice(m.text);
			if (m.type === 'record') void this.session.api?.chat.publish(m.record).catch(() => {});
			return;
		}
		const i = id === 'self' ? 0 : this.slots.get(id);
		if (i === undefined) return;
		const s = this.state;
		if (m.type === 'claim' && i < 0) {
			const index = Number(m.slot);
			if (
				!Number.isInteger(index) ||
				index < 1 ||
				index > 3 ||
				s.players[index].active ||
				!s.players[index].life
			) {
				this.session.send({ type: 'notice', text: '해당 슬롯에 참가할 수 없습니다.' }, id);
				return;
			}
			this.slots.set(id, index);
			const p = s.players[index];
			p.active = p.used = true;
			p.name = this.names.get(id) ?? '';
			p.cover = p.inverse = m.inverse === true;
			p.posture = Number(p.cover);
			this.sync(0, true);
			return;
		}
		if (m.type === 'chat' && typeof m.text === 'string') {
			const text = m.text.trim().slice(0, 1000),
				now = performance.now();
			if (!text || now - (this.lastChat.get(id) ?? -Infinity) < 400) return;
			this.lastChat.set(id, now);
			const record = {
				from: i < 0 ? 0 : i + 1,
				name: this.names.get(id) || (i < 0 ? '관전자' : 'P' + (i + 1)),
				text,
				timestamp: new Date().toISOString(),
			};
			this.session.send({ type: 'record', record });
			void this.session.api?.chat.publish(record).catch(() => {});
			return;
		}
		if (i < 1 || !alive(s, i) || m.round !== s.round || m.stage !== s.stage) return;
		if (m.type === 'cover' && typeof m.value === 'boolean') setCover(s, i, m.value);
		if (m.type === 'fire' && m.wave === s.wave) {
			const now = performance.now();
			if (now - (this.lastShot.get(id) ?? -Infinity) < 55) return;
			this.lastShot.set(id, now);
			fire(s, i, m.direction);
		}
	}
	input(command: Record<string, unknown>) {
		const { round, stage, wave } = this.state;
		this.session.send({ ...command, round, stage, wave });
	}
}
