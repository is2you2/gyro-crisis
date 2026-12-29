import { initial, chooseContinue, alive, fire, throwBack, setCover, type Match } from './match.js';
import { Session, type ConnectionState } from './session.js';
import type { EventMessage } from '../../works/remote-play-sdk.js';

export type Role = 'solo' | 'pc' | 'phone';
type UI = {
	role: (role: Role) => void;
	ticket: (pin: string, url: string) => void;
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
	private phones = new Map<number, string>();
	private tickets = new Map<string, { pin: string; expires: number }>();
	private attempts = new Map<string, number>();
	private invitation = '';
	private lastSync = 0;
	private ui: UI;
	state = initial();
	constructor(ui: UI) {
		this.ui = ui;
		this.session = new Session({
			...ui,
			invite: (url, qr) => {
				this.invitation = url;
				if (!url) {
					this.tickets.clear();
					ui.role('solo');
				}
				ui.invite(url, qr);
			},
			name: (id, name) => {
				this.names.set(id, label(name));
				const i = id === 'self' ? 0 : this.slots.get(id);
				if (!this.session.guest && i !== undefined && i >= 0 && this.phones.get(i) !== id)
					this.state.players[i].name = label(name);
			},
			open: (id) => {
				if (this.session.guest) return;
				this.slots.set(id, -1);
				this.sync(0, true);
			},
			close: (id) => {
				const i = this.slots.get(id);
				this.tickets.delete(id);
				this.attempts.delete(id);
				if (i !== undefined && i >= 0 && this.phones.has(i)) {
					// Losing a guest PC leaves its phone playing independently.
					if (this.phones.get(i) === id) this.detach(i);
					else this.phones.delete(i);
				} else if (i !== undefined && i >= 1) {
					const p = this.state.players[i];
					p.active = false;
					p.cover = true;
					p.name = '';
				}
				this.slots.delete(id);
				this.names.delete(id);
				this.lastChat.delete(id);
				this.lastShot.delete(id);
				this.sync(0, true);
			},
			packet: (id, m) => this.packet(id, m),
		});
	}
	private detach(slot: number) {
		const phone = this.phones.get(slot);
		if (!phone) return;
		this.slots.set(phone, -1);
		this.phones.delete(slot);
		setCover(this.state, slot, true);
		if (slot === 0) this.ui.role('solo');
	}
	sync(now: number, force = false) {
		if (!this.slots.size || (!force && now - this.lastSync < 50)) return;
		this.lastSync = now;
		for (const [id, slot] of this.slots) {
			const phone = this.phones.get(slot);
			const role: Role = phone ? (phone === id ? 'phone' : 'pc') : 'solo';
			this.session.send({ type: 'state', state: this.state, slot, role }, id, !force);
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
				this.ui.role(m.role === 'phone' || m.role === 'pc' ? m.role : 'solo');
			}
			if (m.type === 'ticket' && typeof m.pin === 'string' && typeof m.url === 'string')
				this.ui.ticket(m.pin, m.url);
			if (m.type === 'notice' && typeof m.text === 'string') this.ui.notice(m.text);
			if (m.type === 'record') void this.session.api?.chat.publish(m.record).catch(() => {});
			return;
		}
		const i = id === 'self' ? 0 : this.slots.get(id);
		if (i === undefined) return;
		const s = this.state;
		if (m.type === 'cancel-ticket') {
			this.tickets.delete(id);
			return;
		}
		if (m.type === 'request-ticket' && i >= 0 && !this.phones.has(i) && this.invitation) {
			let pin: string;
			do {
				pin = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
			} while ([...this.tickets.values()].some((t) => t.pin === pin));
			this.tickets.set(id, { pin, expires: performance.now() + 120000 });
			if (id === 'self') this.ui.ticket(pin, this.invitation);
			else this.session.send({ type: 'ticket', pin, url: this.invitation }, id);
			return;
		}
		if (m.type === 'pair' && i < 0) {
			const now = performance.now();
			if (now < (this.attempts.get(id) ?? 0)) return;
			this.attempts.set(id, now + 1000);
			for (const [owner, ticket] of this.tickets) {
				if (ticket.pin !== m.pin || ticket.expires <= now) continue;
				const index = owner === 'self' ? 0 : this.slots.get(owner);
				if (index === undefined || index < 0 || this.phones.has(index)) continue;
				this.tickets.delete(owner);
				this.phones.set(index, id);
				this.slots.set(id, index);
				const player = s.players[index];
				setCover(s, index, player.inverse);
				if (index === 0) this.ui.role('pc');
				this.sync(0, true);
				return;
			}
			this.session.send({ type: 'notice', text: '연결 코드가 잘못되었거나 만료되었습니다.' }, id);
			return;
		}
		if (m.type === 'unpair' && i >= 0) {
			this.detach(i);
			this.sync(0, true);
			return;
		}
		if (m.type === 'claim' && i < 0) {
			const index = Number(m.slot);
			if (
				!Number.isInteger(index) ||
				index < 1 ||
				index > 3 ||
				s.players[index].active ||
				(!s.players[index].life && !s.players[index].coins)
			) {
				this.session.send({ type: 'notice', text: '해당 슬롯에 참가할 수 없습니다.' }, id);
				return;
			}
			this.slots.set(id, index);
			const p = s.players[index];
			p.active = p.used = true;
			if (!p.life) chooseContinue(s, index, true);
			p.name = this.names.get(id) ?? '';
			p.cover = p.inverse = m.inverse !== false;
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
		if (i < 0 || (this.phones.has(i) && this.phones.get(i) !== id) || m.round !== s.round) return;
		if (m.type === 'continue' && typeof m.accept === 'boolean' && m.coins === s.players[i].coins) {
			if (chooseContinue(s, i, m.accept)) this.sync(0, true);
			return;
		}
		if (!alive(s, i) || m.stage !== s.stage) return;
		if (m.type === 'cover' && typeof m.value === 'boolean') setCover(s, i, m.value);
		if (m.type === 'return' && m.wave === s.wave) throwBack(s, i);
		if (m.type === 'fire' && m.wave === s.wave) {
			const now = performance.now();
			if (now - (this.lastShot.get(id) ?? -Infinity) < 55) return;
			this.lastShot.set(id, now);
			fire(s, i, m.direction);
		}
	}
	input(command: Record<string, unknown>) {
		const { round, stage, wave } = this.state;
		if (this.session.guest) this.session.send({ ...command, round, stage, wave });
		else this.packet('self', { ...command, round, stage, wave });
	}
}
