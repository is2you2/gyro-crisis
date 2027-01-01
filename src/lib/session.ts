import {
	connectEmberModule,
	type Ember,
	type Capabilities,
	type EventMessage,
	type Room,
} from '../../works/remote-play-sdk.js';

const descriptor = {
	version: 1,
	id: 'gyro-rail-shooter',
	title: 'Gyro Rail Shooter',
	controls: [],
	inputSettings: false,
	chat: true,
};
const nonce = () =>
	Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => n.toString(16).padStart(2, '0')).join('');
type Signal = {
	type: 'hello' | 'offer' | 'answer' | 'ice';
	key: string;
	sdp?: string;
	candidate?: RTCIceCandidateInit;
};
type Link = {
	pc: RTCPeerConnection;
	channel?: RTCDataChannel;
	key: string;
	queue: Promise<void>;
	ice: RTCIceCandidateInit[];
	timeout: number;
};
export type ConnectionState = 'offline' | 'opening' | 'hosting' | 'joining' | 'connected' | 'failed';
type Hooks = {
	status: (state: ConnectionState, message?: string) => void;
	invite: (url: string, qr: string) => void;
	name: (id: string, name: string) => void;
	open: (id: string) => void;
	close: (id: string) => void;
	packet: (id: string, message: unknown) => void;
	focus: (open: boolean) => void;
	sensorEvent: (event: EventMessage) => void;
};
export class Session {
	readonly guest = new URL(location.href).searchParams.get('grsGuest') === '1';
	api?: Ember;
	capabilities?: Capabilities;
	private room?: Room;
	private links = new Map<string, Link>();
	private pending: EventMessage[] = [];
	private key = '';
	private disposed = false;
	private opening = false;
	private closing = false;
	private wait = 0;
	private hooks: Hooks;
	constructor(hooks: Hooks) {
		this.hooks = hooks;
	}
	async connect() {
		if (this.opening || this.closing || this.disposed || this.room) return;
		if (window.parent === window) {
			this.hooks.status('offline');
			return;
		}
		this.opening = true;
		this.hooks.status(this.guest ? 'joining' : 'opening');
		try {
			if (!this.api) {
				const api = await connectEmberModule();
				if (this.disposed) {
					api.dispose();
					return;
				}
				this.api = api;
				api.onEvent((e) => this.event(e));
				// Probe independently: older parents may reject or time out without affecting room setup.
				void api
					.capabilities()
					.then((value) => {
						this.capabilities = value;
					})
					.catch(() => {});
			}
			const api = this.api;
			await api.request('describe', { descriptor });
			if (this.disposed) return;
			const url = new URL(location.href);
			url.searchParams.set('grsGuest', '1');
			const room = this.guest
				? await api.request('join')
				: await api.request('open-local', { descriptor, roomId: nonce(), url: url.href });
			if (this.disposed) return;
			this.room = room;
			this.hooks.name('self', room.name ?? '');
			if (this.guest) {
				this.key = nonce();
				// Waiting for signaling and establishing ICE are separate stages.
				this.wait = window.setTimeout(() => this.fail('호스트 응답 시간 초과'), 20000);
				api.send(room.hostId, { type: 'hello', key: this.key });
			} else {
				const link = room.joinUrls?.[0];
				if (!link) throw Error('초대 주소를 받지 못했습니다');
				this.hooks.status('hosting');
				this.hooks.invite(link, '');
				void api.qr
					.svg(link)
					.then((svg) => {
						if (this.room === room)
							this.hooks.invite(link, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
					})
					.catch(() => {});
			}
			for (const e of this.pending.splice(0)) this.event(e);
		} catch (e) {
			await this.fail(e instanceof Error ? e.message : '연결 실패');
		} finally {
			this.opening = false;
		}
	}
	private event(e: EventMessage) {
		if (this.disposed || this.closing) return;
		if (e.type === 'sensor-orientation' || e.type === 'sensor-motion' || e.type === 'sensor-status') {
			this.hooks.sensorEvent(e);
			return;
		}
		if (e.type === 'chat-focus' || e.type === 'input-settings') {
			this.hooks.focus(e.open);
			return;
		}
		if (e.type === 'chat-send') {
			this.hooks.packet('self', { type: 'chat', text: e.text });
			return;
		}
		if (!this.room) {
			if (this.opening && e.type.startsWith('rp:') && this.pending.length < 128) this.pending.push(e);
			return;
		}
		const room = this.room;
		switch (e.type) {
			case 'rp:participant-joined':
			case 'rp:participant-name':
				this.hooks.name(e.peerId === room.peerId ? 'self' : e.peerId, e.name ?? '');
				break;
			case 'rp:closed':
			case 'rp:error':
				void this.fail(e.message ?? '방 연결이 종료되었습니다');
				break;
			case 'rp:participant-left':
			case 'rp:peer-left':
				this.drop(e.peerId);
				break;
			case 'configuration':
				room.rtcConfiguration = e.rtcConfiguration;
				for (const [id, l] of this.links) {
					l.pc.setConfiguration(e.rtcConfiguration);
					if (!this.guest) this.offer(id, l);
				}
				break;
			case 'rp:data':
				if (this.guest && e.from !== room.hostId) return;
				if (e.from && e.from !== 'self' && e.from !== room.peerId) this.signal(e.from, e.data as Signal);
		}
	}
	private create(id: string, key: string) {
		this.drop(id, false);
		if (this.guest) clearTimeout(this.wait);
		const pc = new RTCPeerConnection(this.room!.rtcConfiguration);
		const l: Link = {
			pc,
			key,
			queue: Promise.resolve(),
			ice: [],
			timeout: window.setTimeout(() => this.drop(id), 30000),
		};
		this.links.set(id, l);
		pc.onicecandidate = ({ candidate }) => {
			if (candidate && this.links.get(id) === l)
				this.api?.send(id, { type: 'ice', candidate: candidate.toJSON(), key });
		};
		pc.onconnectionstatechange = () => {
			if (this.links.get(id) !== l) return;
			if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.drop(id);
			if (pc.connectionState === 'disconnected') {
				window.setTimeout(() => {
					if (this.links.get(id) === l && pc.connectionState === 'disconnected') this.drop(id);
				}, 6000);
			}
		};
		const bind = (channel: RTCDataChannel) => {
			if (channel.label !== 'gyro-v1' || l.channel) {
				channel.close();
				return;
			}
			l.channel = channel;
			let opened = false;
			const activate = () => {
				if (opened || this.links.get(id) !== l) return;
				opened = true;
				clearTimeout(l.timeout);
				clearTimeout(this.wait);
				if (this.guest) this.hooks.status('connected');
				this.hooks.open(id);
			};
			channel.onopen = activate;
			if (channel.readyState === 'open') activate();
			channel.onclose = () => {
				if (this.links.get(id) === l) this.drop(id);
			};
			channel.onmessage = ({ data }) => {
				if (this.links.get(id) !== l || typeof data !== 'string' || data.length > 32768) return;
				let value: unknown;
				try {
					value = JSON.parse(data);
				} catch {
					return;
				}
				this.hooks.packet(id, value);
			};
		};
		if (this.guest) pc.ondatachannel = (e) => bind(e.channel);
		else bind(pc.createDataChannel('gyro-v1'));
		return l;
	}
	private enqueue(id: string, l: Link, fn: () => Promise<void>) {
		l.queue = l.queue
			.then(async () => {
				if (this.links.get(id) === l) await fn();
			})
			.catch(() => {
				if (this.links.get(id) === l) this.drop(id);
			});
	}
	private offer(id: string, l: Link) {
		this.enqueue(id, l, async () => {
			const pc = l.pc;
			await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
			this.api?.send(id, { type: 'offer', key: l.key, sdp: pc.localDescription?.sdp });
		});
	}
	private signal(id: string, s: Signal) {
		if (!s || typeof s.key !== 'string' || !/^[a-f0-9]{12}$/.test(s.key)) return;
		let link = this.links.get(id);
		if (!this.guest && s.type === 'hello') {
			if (link?.key === s.key || this.links.size >= 12) return;
			this.offer(id, this.create(id, s.key));
			return;
		}
		if (this.guest && !link && s.key === this.key) link = this.create(id, s.key);
		if (!link || link.key !== s.key) return;
		const l = link,
			pc = l.pc;
		this.enqueue(id, l, async () => {
			if (s.type === 'ice' && s.candidate) {
				if (pc.remoteDescription) await pc.addIceCandidate(s.candidate);
				else if (l.ice.length < 128) l.ice.push(s.candidate);
			} else if (s.type === (this.guest ? 'offer' : 'answer') && s.sdp) {
				await pc.setRemoteDescription({ type: this.guest ? 'offer' : 'answer', sdp: s.sdp });
				for (const candidate of l.ice.splice(0)) await pc.addIceCandidate(candidate);
				if (this.guest) {
					await pc.setLocalDescription(await pc.createAnswer());
					this.api?.send(id, { type: 'answer', sdp: pc.localDescription?.sdp, key: l.key });
				}
			}
		});
	}
	send(message: unknown, id = this.guest ? this.room?.hostId : undefined, snapshot = false) {
		const data = JSON.stringify(message);
		for (const [peer, l] of this.links) {
			if (id && id !== peer) continue;
			const dc = l.channel;
			if (dc?.readyState !== 'open' || (snapshot && dc.bufferedAmount > 16384)) continue;
			try {
				dc.send(data);
			} catch {
				this.drop(peer);
			}
		}
	}
	private drop(id: string, notify = true) {
		const l = this.links.get(id);
		if (!l) return;
		this.links.delete(id);
		clearTimeout(l.timeout);
		l.channel?.close();
		l.pc.close();
		this.hooks.close(id);
		if (this.guest && notify) void this.fail('호스트와의 연결이 끊겼습니다');
	}
	private reset() {
		clearTimeout(this.wait);
		this.room = undefined;
		this.pending = [];
		for (const id of this.links.keys()) this.drop(id, false);
		this.hooks.invite('', '');
		this.hooks.focus(false);
	}
	async leave() {
		await this.fail('');
	}
	private async fail(message: string) {
		if (this.closing || this.disposed) return;
		this.closing = true;
		this.reset();
		await this.api?.request('close').catch(() => {});
		this.closing = false;
		if (!this.disposed) this.hooks.status(message ? 'failed' : 'offline', message);
	}
	dispose() {
		this.disposed = true;
		this.reset();
		this.api?.dispose();
	}
}
