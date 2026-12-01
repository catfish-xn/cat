/**
 * Product lifecycle for online play: lobby → match → ranking. Owns the lobby page, the
 * eight-seat sidebar and the ranking overlay, and routes server pushes into RemoteSession.
 * Nothing here decides rules; it only shows what the server sent.
 */
import { freeRerollsUsed } from '../../simulation/free-rerolls';
import type ConfiscationDisplay from '../../presentation/confiscation-display';
import { enforcerConfiscates } from '../../simulation/strategy-snapshot';
import { UNIT_DEFINITIONS } from '../../simulation/units';
import { ITEM_DEFINITIONS } from '../../simulation/content/g2-3-item-registry';
import { deriveTraits } from '../../simulation/trait-snapshot';
import { combatEquipmentDisplay } from '../../presentation/battle-equipment';
import type { SessionChange } from '../../m6/contracts';
import type { ReceiptFailure } from '../../server/net/messages';
import type { MatchEvent, MatchFailure, MatchState } from '../../simulation/match-types';
import { displayUnitName } from '../display-names';
import { ANOMALY_SELL_BLOCKED } from '../strategy-panel';
import { anomalyDisplayName } from '../../presentation/g23-display';
import { augmentDisplayName } from '../../presentation/augment-display';
import type { ReplaySnapshot } from '../../replay';
import { CarouselHoldingSlot, readHeldCarouselUnits } from './carousel-holding';
import { LazyCarouselPanel } from './carousel-panel-loader';
import { boardFeedGeneration, provideCarouselControls, provideLegendControls, publishCarousel, publishLegendWalk, publishPlayerDamage, publishScout, setBoardLegends, setBoardWarmHints } from '../board-feed';
import type { PvpDamageFeedback } from '../../presentation/pvp-damage';
import { readLegendChoice } from '../legend-choice';
import { s13AssetUrl } from '../../presentation/s13-assets';
import { getHeroIdentity } from '../../presentation/hero-identity';
import { LazyBattleOutcome } from './battle-outcome-loader';
import { LazyBattleSummary } from './battle-summary-loader';
import { EconomyHint } from './economy-hint';
import { LeftPanelToggle } from './left-panel-toggle';
import { OnlineSound, type SoundCue } from './sound';
import { Lobby } from './lobby';
import { LazyScoutMinimap } from './scout-minimap-loader';
import { OpponentBoardPanel, publicTraitRows } from './opponent-board';
import { traitColumnShowRows } from '../trait-column';
import { PlayersSidebar } from './players-sidebar';
import type { ConfirmedCommand, ConnectionStatus, GameClient, LobbyView, PlayerView, RefusedCommand, SeatPublic } from './protocol';
import { LazyEliminationCard, LazyRankingOverlay } from './ranking-loader';
import { rankBattle } from '../../presentation/battle-ranking';
import type { CombatReplay } from '../../simulation/combat-replay-view';
import type { RemoteSession } from './remote-session';
import type { SceneApplication } from './scene-application';
import type { OnlineBoardMounts } from '../app-shell';
import { LazyOpeningEncounterHud } from '../opening-encounter-hud-loader';
import { forgetServerNow, noteServerNow } from '../../presentation/anvil-display';
import { readOpeningDisplay, type OpeningForgeProgressDisplay, type OpeningMelProgressDisplay } from '../../presentation/opening-encounter-text';

export interface OnlineHooks {
  /** The server replaced my state outside a command: redraw everything. */
  refresh(): void;
  clearInput(): void;
  status(message: string): void;
  changed?(change: SessionChange): void;
  /** The server confirmed pending commands of mine; the state already shows them. */
  confirmed?(commands: readonly ConfirmedCommand[]): void;
  /** A pending command was refused or lost receipt tracking; `text` names transport/room issues, else `reason` is a rule failure. */
  refused?(commandId: number, reason: MatchFailure | null, text: string | null): void;
  /** The server's own events behind a state push (T10: deadline auto-deployment, post-battle merges), after it is shown. */
  serverEvents?(events: readonly MatchEvent[]): void;
  /** All receipted merges in this push, once after its final redraw (commands and server events together). */
  upgrades?(events: readonly MatchEvent[]): void;
  /** v15: an orb claimed in the frozen moment before the battle was refused by the rules after its ok receipt. */
  orbClaimRefused?(orbId: string, reason: string): void;
}
/** Status text of the post-battle merges among server events (T10 §15.3), or null when there are none. */
export function mergeNotice(events: readonly MatchEvent[]): string | null {
  const upgrades = events.filter(event => event.type === 'unitUpgraded');
  return upgrades.length ? `战后合并 · ${upgrades.map(event => `${displayUnitName(event.definitionId)} → ${event.toStar}★`).join(' · ')}` : null;
}
/** Refusals that are not rule failures (docs/UI_REQUESTS.md B2 错误码表); everything else uses the offline wording. */
const NON_RULE_REFUSALS: Partial<Record<ReceiptFailure, string>> = {
  'seat-revision-mismatch': '画面已更新 · 请重新操作', 'stale-round': '回合已变化 · 请重新操作', 'resync-required': '画面已更新 · 请重新操作',
  'unknown-seat': '席位不存在', 'seat-eliminated': '你已被淘汰，只能观看', 'room-phase': '当前阶段不能操作',
  'seat-controlled': '机器人接管中 · 正在接回席位', 'control-revoked': '席位控制已变更 · 请重新操作',
  'no-room': '对局已不存在', 'wrong-room': '对局已更换，请刷新页面', 'not-authenticated': '连接未绑定席位 · 正在恢复',
  'rate-limited': '操作过快 · 请稍后再试', 'invalid-message': '客户端发送了无效命令（请刷新页面）', 'commandId-conflict': '命令编号冲突（请刷新页面）',
  'unsupported-protocol': '客户端版本过旧，请刷新页面',
  // G1-P7 (MATCH_CONTRACT P7 CarouselFailure and §21.1 stale-carousel): what a player can run into when clicking a slot.
  'stale-carousel': '选秀画面已更新 · 请重新选择', 'seat-locked': '还没轮到你选秀 · 生命越低越先放行', 'slot-taken': '这个单位已被选走 · 请换一个',
  'already-picked': '你已经选过了', 'invalid-slot': '选秀位置无效 · 请重新选择', 'carousel-closed': '选秀已结束 · 服务器已代选',
};
const RECONNECTING = '连接中断，重连中…';
const SUPERSEDED = '已在别处打开此席位 · 本页停止操作';
/** Shown in the top status badge for a while after a resume took my seat back from a bot (B6). */
const RECLAIMED = '已接回席位 · 机器人代打已结束';
const RECLAIMED_NOTICE_MS = 8_000;
type Mode = 'online-lobby' | 'active' | 'online-ended';

export class OnlineApplication implements SceneApplication {
  private mode: Mode = 'online-lobby';
  private lobby: Lobby;
  private sidebar: PlayersSidebar;
  private opponentBoard: OpponentBoardPanel;
  private minimap: LazyScoutMinimap;
  /** TFT: the opponent's chosen augments on their side of the board during my PvP battle (lazy chunk). */
  private opponentAugments: import('./opponent-augment-strip').OpponentAugmentStrip | null = null;
  private carousel: LazyCarouselPanel;
  private carouselHolding: CarouselHoldingSlot;
  /** G5: battle ranking (right column) and the preparation economy hint. */
  private summary: LazyBattleSummary;
  private economy: EconomyHint;
  private leftToggle: LeftPanelToggle;
  private sound = new OnlineSound();
  /** My seat is eliminated while the match goes on: watch only (TFT keeps the screen, the ranking comes at the end). */
  private spectating = false;
  private ranking: LazyRankingOverlay;
  /** Item 7 of the 2D gap list: result banner when my battle ends, bolts into my HP bar when I lose HP. */
  private outcome: LazyBattleOutcome;
  /** Item 3: placement card the moment I am eliminated while the match goes on. */
  private elimination: LazyEliminationCard;
  /** PR8: the match's opening encounter (intro card, opening-round banner, "本局奇遇" chip, 3-5 monkey toast). */
  private opening: LazyOpeningEncounterHud;
  /** My battle seen playing back (its replay and PvP opponent name), so its end shows the banner once. */
  private watched: { readonly replay: CombatReplay; readonly opponent: string | null } | null = null;
  /** HP I lost in the last view push, and my rank if that push eliminated me: both wait for the playback to end. */
  private pendingHit: number | null = null;
  private pendingRank: number | null | undefined = undefined;
  private hitLanding = false;
  private view: PlayerView | null = null;
  confiscation?: ConfiscationDisplay;
  /** board-feed subscription the 3D carousel was last sent to, and the next seat release that changes what it draws. */
  private carouselFeedGeneration = -1;
  private carouselNextRelease = Infinity;
  private scoutFeedGeneration = -1;
  private withdrawCarouselControls: () => void;
  private withdrawLegendControls: () => void;
  /** The room's combat phase (frozen roster or battle), also before my seat's own state shows the battle (v15 orb claims). */
  get roomInCombat(): boolean { return this.view?.phase.kind === 'combat'; }
  private unlisten: () => void;
  private unsubscribe: () => void;
  private disposed = false;
  private damageFx: Promise<PvpDamageFeedback | null>;
  private ignoreNextDelta = true;
  replaySelectedUnit: string | null = null;
  /** @param mounts Online-only board-frame mounts (countdown above the board, shop dock below); the sidebar then keeps only the phase badge. */
  constructor(private readonly session: RemoteSession, private readonly client: GameClient, private readonly hooks: OnlineHooks, private readonly mounts: OnlineBoardMounts | null = null) {
    // Until the optional chunk loads, keep the normal equipment path without a stamp.
    void import('../../presentation/confiscation-display').then(module => this.confiscation = new module.default(
      enforcerConfiscates, UNIT_DEFINITIONS, ITEM_DEFINITIONS, deriveTraits, combatEquipmentDisplay,
    )).catch(() => {});
    const app = document.getElementById('app')!;
    document.body.dataset.online = client.transport;
    this.lobby = new Lobby(app, { join: name => client.joinQueue(name, readLegendChoice()), leave: () => client.leaveQueue(), start: () => client.startMatch() });
    app.prepend(this.lobby.root);
    this.sidebar = new PlayersSidebar(app, mounts?.countdown ?? null, seatId => this.toggleBoard(seatId));
    this.damageFx = import('../../presentation/pvp-damage').then(module => {
      const feedback = module.createPvpDamageFeedback(this.sidebar.root, publishPlayerDamage);
      if (this.disposed) feedback.dispose();
      return feedback;
    }).catch(error => { console.warn('PvP 扣血表现加载失败', error); return null; });
    const frame = document.getElementById('board-frame') ?? app;
    this.opponentBoard = new OpponentBoardPanel(frame, () => this.session.state.preparation.board, () => { this.sidebar.setViewing(null); this.syncScout(); });
    this.minimap = new LazyScoutMinimap(app, seatId => this.toggleBoard(seatId));
    void import('./opponent-augment-strip').then(module => {
      if (this.disposed) return;
      this.opponentAugments = new module.OpponentAugmentStrip(document.getElementById('board-root') ?? frame);
      this.syncOpponentAugments();
    }).catch(() => undefined);
    this.carousel = new LazyCarouselPanel(frame, slot => this.pickCarousel(slot), () => this.syncCarouselMode(), () => this.syncCarouselMode());
    this.carouselHolding = new CarouselHoldingSlot(frame, unitId => this.session.sell(unitId));
    this.withdrawCarouselControls = provideCarouselControls({ pick: slot => { this.carousel.pickSlot(slot); }, hover: slot => this.carousel.hoverSlot(slot) });
    this.withdrawLegendControls = provideLegendControls({ walk: request => client.walk?.(request) ?? false });
    this.summary = new LazyBattleSummary(this.sidebar.root);
    this.economy = new EconomyHint(mounts?.countdown ?? this.sidebar.root);
    this.leftToggle = new LeftPanelToggle();
    const topbar = this.sidebar.root.querySelector('.online-topbar'); topbar?.insertBefore(this.sound.createToggle(), topbar.querySelector('.online-connection'));
    this.ranking = new LazyRankingOverlay(document.body, () => this.again());
    this.outcome = new LazyBattleOutcome(frame);
    this.elimination = new LazyEliminationCard(document.body, () => this.again());
    this.opening = new LazyOpeningEncounterHud(frame, true, this.sidebar.encounterSlot);
    this.session.pause('lobby');
    this.unsubscribe = this.session.subscribe(change => { this.hooks.changed?.(change); this.syncBattleViews(); this.commandSound(change); });
    document.addEventListener('visibilitychange', this.visibility);
    this.unlisten = client.listen({
      lobby: view => this.onLobby(view),
      view: view => this.onView(view),
      state: (state, confirmed, serverEvents) => this.onState(state, confirmed ?? [], serverEvents ?? []),
      replay: (replay, unitIds) => { this.confiscation?.capture(replay.initial); this.session.receiveReplay(replay, unitIds ?? []); this.hooks.clearInput(); this.hooks.refresh(); },
      replayRevised: replay => { if (!this.session.reviseReplay(replay)) this.hooks.refresh(); },
      // The battle of the seat I visit (start, then each revision); a late one for a board I left is dropped.
      watched: (seatId, replay) => {
        if (seatId !== this.opponentBoard.openSeatId || !this.opponentBoard.drawnIn3d) return;
        this.confiscation?.capture(replay.initial, seatId);
        if (!this.session.watchReplay(seatId, replay)) { this.syncScout(); this.hooks.refresh(); }
      },
      refused: refusal => this.onRefused(refusal),
      interrupted: commandIds => this.onInterrupted(commandIds),
      notice: notice => this.hooks.orbClaimRefused?.(notice.orbId, notice.reason),
      connection: status => this.onConnection(status),
      // The room's clock onto mine (the push is taken as fresh), and whose legend it is from my seat.
      legend: (walk, serverNow) => {
        const shift = performance.now() - serverNow, view = this.view;
        publishLegendWalk({ ...walk, startedAt: walk.startedAt + shift, arriveAt: walk.arriveAt + shift,
          who: walk.seatId === view?.mySeatId ? 'me' : walk.seatId === view?.opponentSeatId ? 'opponent' : 'other' });
      },
    });
    this.syncMode();
  }
  get replay(): ReplaySnapshot | null { return null; }
  get isActive(): boolean { return this.mode === 'active' && !document.hidden; }
  private onLobby(view: LobbyView) { this.lobby.render(view); }
  /** A push that only confirms my own commands keeps selection and panels (like a local command); anything else redraws. */
  private onState(state: MatchState, confirmed: readonly ConfirmedCommand[], serverEvents: readonly MatchEvent[]) {
    const damageBattle = this.session.lastBattle;
    void this.damageFx.then(fx => fx?.state(state, damageBattle));
    const before = this.session.state;
    // Stage tracker colours: only finished rounds show a result, so this never spoils the battle still playing back.
    if (state.roundResults !== before.roundResults) this.sidebar.setRoundResults(state.roundResults ?? []);
    if (state.phase === 'gameOver' && before.phase !== 'gameOver') this.leaveScouting();
    // A push I did not cause (no confirmation) that closes my open choice: say what it settled. Usually the room's timeout pick,
    // but a pick of mine whose receipt a reconnect dropped looks the same, so the line stays neutral.
    const settled = confirmed.length ? null : settledChoiceText(before, state);
    // During my battle (T10) an operation's push refreshes the panels and bench under the battle; it is still a confirmation.
    const sameView = this.session.holdsBattle(state) || (!this.session.playingBack && before.phase === state.phase && before.round === state.round);
    if (confirmed.length && sameView) {
      this.session.receiveState(state, [...confirmed.flatMap(command => command.events), ...serverEvents]);
      this.hooks.confirmed?.(confirmed);
    } else {
      this.session.receiveState(state, serverEvents); this.hooks.refresh();
      // The redraw rebuilt the panel and its status line; a phase line the view set just before (the first push of a round
      // sends the view ahead of the seat state) is put back once.
      const line = this.phaseLine;
      if (line && line.round === state.round && line.phase === state.phase) { this.phaseLine = null; this.hooks.status(line.text); }
    }
    const upgrades = [...confirmed.flatMap(command => command.events), ...serverEvents].filter(event => event.type === 'unitUpgraded');
    this.hooks.upgrades?.(upgrades);
    // The settlement's merges arrive before the phase change; its status line keeps them (syncStatus).
    const merged = mergeNotice(serverEvents);
    if (merged) this.mergeNote = { round: state.round, text: merged };
    if (serverEvents.length) this.hooks.serverEvents?.(serverEvents);
    // Shown now and kept at the front of the next preparation line, which would otherwise replace it at once.
    if (settled) { this.settledNote = { round: state.round, text: settled }; this.hooks.status(settled); }
    this.syncWarmHints(); // a reroll or a buy changes the shop
    this.syncOpening(); // my forge count / Mel progress
  }
  private mergeNote: { readonly round: number; readonly text: string } | null = null;
  private settledNote: { readonly round: number; readonly text: string } | null = null;
  private phaseLine: { readonly round: number; readonly phase: string; readonly text: string } | null = null;
  private onRefused(refusal: RefusedCommand) {
    this.carousel.clearPending(); this.publishCarousel3d();
    const text = NON_RULE_REFUSALS[refusal.reason] ?? null;
    this.hooks.refused?.(refusal.commandId, text === null ? refusal.reason as MatchFailure : null, text);
  }
  private onInterrupted(commandIds: readonly number[]) {
    this.carousel.clearPending(); this.publishCarousel3d();
    for (const commandId of commandIds) this.hooks.refused?.(commandId, null, '操作回执中断 · 请确认最新状态后重试');
  }
  private connectionText: string | null = null;
  private reclaimedTimer: number | null = null;
  private onConnection(status: ConnectionStatus) {
    const before = this.connectionText;
    switch (status.kind) {
      case 'online': this.connectionText = null; break;
      case 'reconnecting': this.connectionText = RECONNECTING; break;
      case 'superseded': this.connectionText = SUPERSEDED; break;
      case 'seat-lost':
        this.connectionText = null;
        if (this.mode !== 'online-lobby') { this.backToLobby(); this.hooks.status('席位已失效（服务器重启或对局已结束）· 请重新匹配'); }
        break;
    }
    this.session.offline = this.connectionText;
    this.clearReclaimed();
    this.sidebar.connection(this.connectionText); this.lobby.connection(this.connectionText);
    if (status.kind === 'reconnecting') this.hooks.status(`${RECONNECTING}（第 ${status.attempt} 次，${Math.round(status.delayMs / 1000)} 秒后）`);
    else if (status.kind === 'superseded') this.hooks.status(SUPERSEDED);
    else if (status.kind === 'online' && status.reclaimed) {
      // The status line is redrawn by the snapshot that follows the resume; the badge keeps the notice for a while.
      this.hooks.status(RECLAIMED);
      this.sidebar.connection(RECLAIMED, 'ok');
      this.reclaimedTimer = window.setTimeout(() => { this.reclaimedTimer = null; this.sidebar.connection(this.connectionText); }, RECLAIMED_NOTICE_MS);
    }
    else if (status.kind === 'online' && before !== null) this.hooks.status('已重新连接 · 画面已恢复');
  }
  /** UI cue for my own shop/level changes; reads only the before/after the page already shows. */
  private commandSound(change: SessionChange) {
    if (change.reason !== 'command' || this.mode !== 'active' || this.spectating) return;
    const { before, after } = change;
    if (before.round !== after.round || before.phase !== after.phase) return;
    const upgraded = (change.events as readonly { readonly type?: string }[]).some(event => event.type === 'unitUpgraded');
    let cue: SoundCue | null = null;
    if (after.level > before.level) cue = 'levelUp';
    else if (after.xp > before.xp && after.gold < before.gold) cue = 'xp';
    else if (after.shop.generation !== before.shop.generation && (after.gold < before.gold || freeRerollsUsed(after) > freeRerollsUsed(before))) cue = 'reroll';
    else if (after.gold < before.gold) cue = 'buy';
    // Only a real sale: gold up and one of my units gone (a loot orb's gold keeps every unit).
    else if (after.gold > before.gold) {
      const kept = new Set(after.preparation.units.map(unit => unit.id));
      if (before.preparation.units.some(unit => unit.team === 'player' && !kept.has(unit.id))) cue = 'sell';
    }
    // A move between bench and board (or a swap) with no gold change: a soft placement thud. Only units on both sides
    // count, so a hero arriving from an orb or the carousel (nothing moved) stays silent.
    else if (after.gold === before.gold) {
      const where = new Map(before.preparation.units.filter(unit => unit.team === 'player').map(unit => [unit.id, JSON.stringify(unit.location)]));
      if (after.preparation.units.some(unit => unit.team === 'player' && where.has(unit.id) && where.get(unit.id) !== JSON.stringify(unit.location))) cue = 'place';
    }
    if (upgraded) cue = 'starUp';
    if (cue) this.sound.play(cue);
  }
  /** Phase, my HP and match-end cues from the room view. */
  private viewSound(view: PlayerView) {
    const previous = this.view, me = view.seats.find(seat => seat.seatId === view.mySeatId);
    const before = previous?.seats.find(seat => seat.seatId === view.mySeatId);
    if (me && before && me.hp < before.hp) this.sound.play('hpLoss');
    if (!previous || previous.phase.kind === view.phase.kind) return;
    if (view.phase.kind === 'preparation') this.sound.play('prep');
    else if (view.phase.kind === 'combat') this.sound.play('combat');
    else if (view.phase.kind === 'choice') this.sound.play('choice');
    else if (view.phase.kind === 'ended' && me?.rank != null) this.sound.play(me.rank <= 4 ? 'win' : 'lose');
  }
  private lastTick: number | null = null;
  private onView(view: PlayerView) {
    this.confiscation?.observe(view);
    if (this.mode !== 'online-lobby') this.viewSound(view);
    if (this.mode === 'active') this.noteOutcome(view);
    noteServerNow(view.phase.serverNow); // the anvil armory counts the server's own deadline down
    this.view = view; this.sidebar.render(view); this.opponentBoard.update(view.seats, view.mySeatId);
    void this.damageFx.then(fx => fx?.view(view));
    // Cosmetic: the little legends the 3D layer stands beside the board (a seat from an older server names none).
    const legendOf = (seatId: string | null) => view.seats.find(seat => seat.seatId === seatId)?.legend ?? null;
    setBoardLegends({ me: legendOf(view.mySeatId) ?? readLegendChoice(), opponent: view.opponentSeatId ? legendOf(view.opponentSeatId) ?? 'default' : null });
    this.syncScout();
    this.syncSpectating(view);
    this.syncCarousel(view);
    this.syncBattleViews();
    if (view.phase.kind === 'ended') {
      this.leaveScouting();
      // syncMode first: the panel reads body[data-online-mode] while re-rendering to show the online end text.
      if (this.mode !== 'online-ended') { this.mode = 'online-ended'; this.session.skipPlayback(); this.session.pause('ended'); this.syncMode(); this.hooks.clearInput(); this.hooks.refresh(); }
      this.elimination.hide(); this.pendingHit = null; this.pendingRank = undefined;
      this.opening.hideAll(); this.opening.forgetMatch();
      if (view.ranking) this.ranking.render(view.ranking, view.mySeatId);
      else if (view.fault) { this.ranking.renderFault(view.fault.detail); this.hooks.status(`对局异常结束：${view.fault.detail}`); }
      return;
    }
    if (view.phase.kind !== 'lobby' && this.mode === 'online-lobby') {
      this.mode = 'active'; this.session.resume('lobby'); this.ignoreNextDelta = true; this.hooks.refresh(); this.syncMode();
      this.hooks.status('对局开始 · 准备阶段结束时服务器自动开战，无需点击开始');
    }
    this.syncStatus(view);
    this.syncOpening();
  }
  /**
   * PR8: the public encounter of the view (the same for every seat and spectator), with my own progress from my private
   * seat view (opening forges left, Mel's threshold). A view of an older server without the field falls back to my seat
   * view's copy of the same whitelist.
   */
  private syncOpening() {
    const view = this.view;
    if (!view || this.mode !== 'active' || view.phase.kind === 'lobby' || view.phase.kind === 'ended') { this.opening.hideAll(); return; }
    const state = this.session.state as MatchState & { readonly openingEncounter?: unknown; readonly openingForgeProgress?: OpeningForgeProgressDisplay | null; readonly openingMelProgress?: OpeningMelProgressDisplay | null };
    const encounter = readOpeningDisplay(view.openingEncounter) ?? readOpeningDisplay(state.openingEncounter);
    this.opening.update({ encounter, matchKey: `${view.mySeatId}|${view.seats.map(seat => `${seat.seatId}:${seat.name}`).join(',')}`, round: view.phase.round,
      // v22: the opening anvils are bench units now, so no "锻造器 剩余 N" count (it would never go down).
      forge: null, mel: state.openingMelProgress ?? null, choiceOpen: state.pendingChoice != null });
  }
  private lastPhase = '';
  /** Remembers what the last push did to my seat (HP lost, eliminated); `flushOutcome` shows it once my battle stops playing. */
  private noteOutcome(view: PlayerView) {
    const me = view.seats.find(seat => seat.seatId === view.mySeatId);
    const before = this.view?.seats.find(seat => seat.seatId === view.mySeatId);
    if (!me || !before || view.phase.kind === 'ended') return;
    if (me.hp < before.hp) this.pendingHit = (this.pendingHit ?? 0) + before.hp - me.hp;
    if (before.alive && !me.alive) this.pendingRank = me.rank;
  }
  /** Per frame: the banner when my battle stops playing back, then the bolts, then the placement card. */
  private flushOutcome() {
    const live = this.session.liveBattle;
    if (live) {
      if (this.watched?.replay !== live.replay) {
        const opponent = this.view?.seats.find(seat => seat.seatId === this.view?.opponentSeatId)?.name ?? null;
        this.watched = { replay: live.replay, opponent };
      }
      return;
    }
    const watched = this.watched;
    if (watched) {
      this.watched = null;
      if (this.mode === 'active' && this.session.lastBattle?.replay === watched.replay) this.outcome.showResult(watched.replay.terminal.result ?? null, watched.opponent);
    }
    if (this.mode !== 'active' || this.hitLanding) return;
    if (this.pendingHit !== null) {
      const damage = this.pendingHit; this.pendingHit = null;
      const source = document.getElementById('board-root'), target = this.sidebar.root.querySelector<HTMLElement>('.online-seat.me .seat-bar');
      if (source && target) {
        // One bolt per enemy unit still standing at the end of my last battle (TFT); at least one.
        const battle = this.session.lastBattle, survivors = battle ? rankBattle(battle.replay).rows.filter(row => row.team !== 'player' && row.alive).length : 1;
        this.hitLanding = true;
        this.outcome.hit(source, target, survivors, damage, () => { this.hitLanding = false; });
        return;
      }
    }
    if (this.pendingRank !== undefined) { const rank = this.pendingRank; this.pendingRank = undefined; this.elimination.show(rank); }
  }
  /** G1-P7: the carousel panel shows exactly while the server view carries one. */
  private syncCarousel(view: PlayerView) {
    if (view.carousel) this.carousel.render(view.carousel, view.seats, view.mySeatId, view.phase.serverNow);
    else this.carousel.hide();
    this.syncCarouselMode();
  }
  private syncCarouselMode() {
    const side = this.carousel.showing;
    if (side) document.body.dataset.onlineCarousel = side; else delete document.body.dataset.onlineCarousel;
    this.publishCarousel3d();
  }
  /**
   * ?render=3d: the carousel side is drawn by the 3D layer from the same view (board-feed BoardCarousel); its clicks come
   * to the room as ground walks. The 2D panel then keeps head, countdown and release order only.
   */
  private publishCarousel3d() {
    this.carouselFeedGeneration = boardFeedGeneration();
    const view = this.view?.carousel ?? null, seats = this.view?.seats ?? [], mySeatId = this.view?.mySeatId ?? '';
    const shown = view !== null && this.carousel.showing === 'carousel';
    const drawn = publishCarousel(() => {
      if (!shown || !view) return null;
      const elapsedMs = this.carousel.elapsedNow() ?? view.elapsedMs, pending = this.carousel.pendingSlot;
      this.carouselNextRelease = Math.min(Infinity, ...Object.values(view.releaseAtMs).filter(at => at > elapsedMs));
      return { id: view.id, elapsedMs, at: performance.now(),
        seats: seats.map(seat => ({ seatId: seat.seatId, me: seat.seatId === mySeatId, releaseAtMs: view.releaseAtMs[seat.seatId] ?? Infinity, ...(seat.legend ? { legend: seat.legend } : {}) })),
        slots: view.slots.map(slot => ({ slot: slot.slot, definitionId: slot.definitionId, starLevel: slot.starLevel,
          cost: getHeroIdentity(slot.definitionId).cost,
          items: slot.items.map(id => ({ id, icon: s13AssetUrl('item', id) })), pickedBy: slot.pickedBy,
          takable: view.eligible && slot.pickedBy === null && pending === null, pending: pending === slot.slot })) };
    }, view !== null);
    this.carousel.drawnIn3d = drawn && shown;
    if (!shown) this.carouselNextRelease = Infinity;
  }
  private carouselReleaseDue(): boolean { return (this.carousel.elapsedNow() ?? -Infinity) >= this.carouselNextRelease; }
  private pickCarousel(slot: number) {
    const sent = this.client.walk?.({ scene: 'carousel', slot }) ?? false;
    if (!sent) { this.carousel.clearPending(); this.hooks.status('选秀行走未发送，请重试'); }
    this.publishCarousel3d();
  }

  /**
   * G5: the stats of my battle add up live while it plays back, then hold its final totals until my next battle starts.
   * The economy hint shows whenever the server sends a preview (preparation and my battle).
   */
  private syncSummary() {
    const playing = this.mode === 'active' && !this.spectating, live = playing ? this.session.liveBattle : null, battle = this.session.lastBattle;
    if (live && battle) this.summary.live(live, battle.roundId); else this.summary.show(battle, playing);
  }
  private syncBattleViews() {
    const state = this.session.state, playing = this.mode === 'active' && !this.spectating;
    this.syncSummary();
    this.economy.render(state, playing);
    // A held unit is sold in the room's preparation or choice window; the seat stays in preparation through the x-4 carousel
    // and under the PvP roster lock, where the server refuses it, so the button follows the room phase too.
    const anomaly = state.pendingChoice?.kind === 'anomaly';
    const sellable = !anomaly && state.phase === 'preparation' && (this.view?.phase.kind === 'preparation' || this.view?.phase.kind === 'choice');
    this.carouselHolding.render(playing ? readHeldCarouselUnits(state) : [], sellable, anomaly ? ANOMALY_SELL_BLOCKED : undefined);
  }
  /** Opens (or closes) the read-only public board of a seat; no command is involved. */
  private toggleBoard(seatId: string) {
    const view = this.view, seat = view?.seats.find(candidate => candidate.seatId === seatId);
    if (!view || !seat) return;
    this.elimination.hide(); // opening a board means watching on
    // In 3D my own avatar is the way back to my board.
    if (seatId === view.mySeatId && this.opponentBoard.drawnIn3d) this.opponentBoard.close();
    else this.opponentBoard.toggle(seat, seatId === view.mySeatId);
    this.sidebar.setViewing(this.opponentBoard.openSeatId); this.syncScout();
  }
  /**
   * ?render=3d: the open seat (never mine) is drawn on the 3D board from its public build only; the panel shrinks to its
   * strip and the trait column shows that seat's traits. Without a 3D layer nothing changes.
   */
  /**
   * Models the 3D layer may warm next (board-feed.ts): my shop's heroes, the next opponent's board, the board I scout; then,
   * while the next opponent is not drawn yet, the boards of every candidate (measured in preparation, never kept pinned).
   */
  private syncWarmHints() {
    // Outside a match (the lobby, after leaving) nothing is warmed for it; a late close or push cannot refill the list.
    if (this.mode !== 'active' || !this.view) { setBoardWarmHints([]); return; }
    const view = this.view, board = (seatId: string | null | undefined) => {
      const seat = seatId && seatId !== view?.mySeatId ? view?.seats.find(candidate => candidate.seatId === seatId) : undefined;
      return (seat?.publicBoard?.units ?? []).filter(unit => !unit.summon).map(unit => unit.definitionId);
    };
    const shop = (this.session.state?.shop?.slots ?? []).flatMap(offer => offer.status === 'available' ? [offer.definitionId] : []);
    const candidates = view.opponentSeatId ? [] : (view.opponentCandidates ?? []).flatMap(seatId => board(seatId));
    setBoardWarmHints([...shop, ...board(view?.opponentSeatId), ...board(this.opponentBoard.openSeatId)], candidates);
  }
  private syncScout() {
    this.syncWarmHints(); // the scouted board joins or leaves the warm list as the panel opens or closes
    this.scoutFeedGeneration = boardFeedGeneration();
    const view = this.view, seatId = this.opponentBoard.openSeatId, wasWatching = this.session.watchedSeat;
    const seat = seatId !== view?.mySeatId ? view?.seats.find(candidate => candidate.seatId === seatId) : undefined;
    // TFT: on its board during combat I watch its battle (the server streams it); anywhere else, or before it arrives, the build.
    const combat = view?.phase.kind === 'combat', wantsBattle = !!seat && combat && !!this.client.watch;
    if (!wantsBattle || this.session.watchedSeat !== seat.seatId) this.session.stopWatching();
    const watching = !!seat && this.session.watchedSeat === seat.seatId;
    const drawn = publishScout(() => seat ? { seatId: seat.seatId, name: seat.name, board: seat.publicBoard, orbs: seat.orbs, ...(seat.legend ? { legend: seat.legend } : {}), ...(seat.interest !== undefined ? { interest: seat.interest } : {}),
      ...(watching ? { watching: true as const } : {}) } : null) && !!seat;
    this.opponentBoard.drawnIn3d = drawn;
    this.syncShopInert();
    this.client.watch?.(drawn && wantsBattle ? seat.seatId : null);
    if (!drawn) this.session.stopWatching();
    this.opponentBoard.root.toggleAttribute('data-combat', combat && !watching);
    this.minimap.render(this.view, seatId);
    traitColumnShowRows(drawn ? publicTraitRows(seat.publicBoard ?? { units: [] }, this.session.state.preparation.board) : null);
    // Leaving a watched battle puts my own board (or battle) back: the scene rebuilds its tokens and drops the old effects.
    if (this.session.watchedSeat !== wasWatching) this.hooks.refresh();
  }
  /**
   * My game ended (room ended, my seat out, or my state at gameOver): a board I was visiting gives way to my own board, the
   * battle I watched there stops (close → syncScout → stopWatching, watch(null)). A paused session would otherwise hold
   * that seat's battle frozen mid-play with no way back. Eliminated, I can open another seat again afterwards.
   */
  private leaveScouting() { this.opponentBoard.close(); }
  private syncSpectating(view: PlayerView) {
    const me = view.seats.find(seat => seat.seatId === view.mySeatId);
    const spectating = me !== undefined && !me.alive && view.phase.kind !== 'ended';
    if (spectating === this.spectating) return;
    this.spectating = spectating; this.session.spectating = spectating;
    if (spectating) this.leaveScouting();
    this.syncMode(); this.hooks.clearInput(); this.hooks.refresh();
    if (spectating) this.hooks.status(`已淘汰 · 第 ${me!.rank ?? '?'} 名 · 观战中 · 点击右侧玩家查看阵容`);
  }
  private syncStatus(view: PlayerView) {
    const key = `${view.phase.kind}/${view.phase.round}`; if (key === this.lastPhase) return; this.lastPhase = key;
    if (this.spectating) return; // the spectate line stays; phases still show in the countdown and sidebar
    // G1-P6: the opponent is drawn when the battle starts; before that only the candidates are known (a single one is certain).
    const candidates = (view.opponentCandidates ?? []).map(seatId => view.seats.find(seat => seat.seatId === seatId)).filter((seat): seat is SeatPublic => seat !== undefined);
    const opponent = view.seats.find(seat => seat.seatId === view.opponentSeatId) ?? (candidates.length === 1 ? candidates[0] : undefined);
    // SR-C14-01 (option A): the first preparation opens at 0 gold under the opening rules; say so instead of leaving an unaffordable shop unexplained.
    const opening = view.phase.round === 1 ? ' · 首轮 0 金币，1-2 战后到账 2 金币' : '';
    if (view.phase.kind === 'preparation') {
      const possible = candidates.length <= 3 ? candidates.map(seat => seat.name).join('、') : `${candidates.length} 人`;
      const note = this.settledNote?.round === view.phase.round ? `${this.settledNote.text} · ` : '';
      const text = note + (opponent ? `对手：${opponent.name} · ${view.phase.roundName} · 倒计时结束自动开战`
        : candidates.length ? `可能的对手：${possible} · ${view.phase.roundName} · 开战时确定`
        : `${view.phase.roundName} · 野怪回合${opening} · 倒计时结束自动开战`);
      this.phaseLine = { round: view.phase.round, phase: 'preparation', text }; this.hooks.status(text);
    }
    else if (view.phase.kind === 'combat') this.hooks.status(opponent ? `对战 ${opponent.name}` : '战斗中');
    const merged = this.mergeNote?.round === view.phase.round ? `${this.mergeNote.text} · ` : '';
    if (view.phase.kind === 'carousel') this.hooks.status('选秀 · 生命越低越先放行 · 倒计时结束仍未选取由服务器代选');
    else if (view.phase.kind === 'choice') this.hooks.status(`${merged}请在倒计时内完成选择 · 超时由服务器代选`);
    else if (view.phase.kind === 'settlement') this.hooks.status(`${merged}回合结算 · 稍后自动进入下一回合`);
  }
  private again() { this.client.reset(); this.backToLobby(); }
  private backToLobby() {
    void this.damageFx.then(fx => fx?.reset());
    this.opening.hideAll(); this.opening.forgetMatch();
    this.ranking.hide(); this.elimination.hide(); this.outcome.clear(); this.watched = null; this.pendingHit = null; this.pendingRank = undefined; this.hitLanding = false;
    this.mode = 'online-lobby'; this.lastPhase = ''; this.phaseLine = null; this.view = null; forgetServerNow(); setBoardLegends(null); setBoardWarmHints([]);
    this.spectating = false; this.session.spectating = false; this.opponentBoard.close();
    this.carousel.hide(); this.syncCarouselMode();
    this.session.forgetBattles();
    this.session.skipPlayback(); this.session.resume('ended'); this.session.pause('lobby'); this.hooks.clearInput(); this.syncMode();
  }
  /** Called by the one Phaser render loop, before active-domain advancement. */
  frame(delta: number): boolean {
    const shown = this.session.combatView;
    this.sidebar.tick(shown?.status === 'running' ? shown.tick : null); this.carousel.tick(); this.syncSummary(); this.flushOutcome(); this.syncOpponentAugments();
    // A 3D layer that subscribed after the last view (or a release time that passed) gets the carousel again.
    if (this.carousel.showing && (this.carouselFeedGeneration !== boardFeedGeneration() || this.carouselReleaseDue())) this.publishCarousel3d();
    if (this.opponentBoard.openSeatId && this.scoutFeedGeneration !== boardFeedGeneration()) this.syncScout();
    // Last three seconds of a preparation: one tick per second.
    const seconds = this.mode === 'active' && !this.spectating && this.view?.phase.kind === 'preparation' ? this.sidebar.secondsLeft() : null;
    if (seconds !== this.lastTick) { this.lastTick = seconds; if (seconds !== null && seconds >= 1 && seconds <= 3) this.sound.play('tick'); }
    if (this.ignoreNextDelta) { this.ignoreNextDelta = false; return false; }
    if (delta > 1000) return false; // a long stall: let the next frame continue from the current state
    return this.isActive;
  }
  private visibility = () => {
    this.ignoreNextDelta = true;
    // The server keeps running while the tab is hidden; on return, show the latest state at once.
    if (!document.hidden && this.session.playingBack) { this.session.skipPlayback(); this.hooks.clearInput(); this.hooks.refresh(); }
  };
  /** The shop is out of reach while not playing, and while the 3D layer shows another seat's board (CSS slides it away). */
  private syncOpponentAugments() {
    this.opponentAugments?.update({ view: this.view, playing: this.mode === 'active' && !this.spectating,
      battlePlaying: !!this.session.liveBattle && !this.session.watchedSeat, scouting: this.opponentBoard.openSeatId !== null });
  }
  private syncShopInert() {
    if (this.mounts) this.mounts.shopDock.inert = !(this.mode === 'active' && !this.spectating) || this.opponentBoard.drawnIn3d;
  }
  private syncMode() {
    document.body.dataset.m6Mode = this.mode === 'active' ? 'active' : this.mode === 'online-ended' ? 'active' : 'startup';
    document.body.dataset.onlineMode = this.mode;
    if (this.spectating) document.body.dataset.onlineSpectating = 'true'; else delete document.body.dataset.onlineSpectating;
    const inGame = this.mode !== 'online-lobby', playing = this.mode === 'active' && !this.spectating;
    this.lobby.show(!inGame); this.sidebar.show(inGame); this.minimap.hidden = !inGame;
    if (!inGame) this.opponentBoard.close();
    const strategy = document.getElementById('strategy-root'); if (strategy) strategy.inert = !playing;
    if (this.mounts) this.mounts.countdown.hidden = !inGame;
    this.syncShopInert();
    const stats = document.getElementById('stats-root'); if (stats) stats.inert = !inGame;
    const canvas = document.querySelector<HTMLCanvasElement>('#board-root canvas'); if (canvas) canvas.style.pointerEvents = playing ? '' : 'none';
    this.syncBattleViews();
  }
  requestNew() { this.hooks.status(this.mode === 'online-ended' ? '对局已结束 · 点击 返回匹配 再来一局' : '联机对局由服务器控制，没有本地新局'); }
  selectReplayUnit(_id: string | null) { /* no replay online */ }
  debug() { return { mode: this.mode, runId: 'online', transport: this.client.transport, connection: this.connectionText, leftCollapsed: this.leftToggle.isCollapsed, sound: { muted: this.sound.isMuted, played: [...this.sound.played] }, spectating: this.spectating, viewingSeatId: this.opponentBoard.openSeatId, phase: this.view?.phase ?? null,
    battleSummary: this.summary.debug(), outcome: this.outcome.debug(), eliminationCard: this.elimination.showing, economy: this.economy.debug(),
    opening: this.opening.debug(), opponentSeatId: this.view?.opponentSeatId ?? null, opponentCandidates: this.view?.opponentCandidates ?? [], carousel: this.view?.carousel ?? null, carouselSide: this.carousel.showing, seats: this.view?.seats ?? [], ranking: this.view?.ranking ?? null, playingBack: this.session.playingBack, paused: this.session.paused }; }
  private clearReclaimed() { if (this.reclaimedTimer !== null) { window.clearTimeout(this.reclaimedTimer); this.reclaimedTimer = null; } }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    void this.damageFx.then(fx => fx?.dispose());
    this.clearReclaimed();
    document.removeEventListener('visibilitychange', this.visibility);
    this.unlisten(); this.unsubscribe(); this.client.dispose();
    this.lobby.dispose(); this.sidebar.dispose(); this.opponentBoard.dispose(); this.minimap.dispose(); this.opponentAugments?.dispose(); this.opponentAugments = null; this.summary.dispose(); this.economy.dispose(); this.leftToggle.dispose(); this.sound.dispose(); this.carousel.dispose(); this.withdrawCarouselControls(); this.withdrawLegendControls(); publishCarousel(() => null); this.carouselHolding.dispose(); delete document.body.dataset.onlineCarousel; this.ranking.dispose(); this.outcome.dispose(); this.elimination.dispose(); this.opening.dispose(); this.session.dispose();
    delete document.body.dataset.online; delete document.body.dataset.onlineMode; delete document.body.dataset.onlineSpectating;
  }
}

/**
 * The line for a choice that closed without a confirmation of mine: `before` had it open, `after` no longer does. Anomaly and
 * augment name what the rules granted; other kinds say it closed. Neutral wording: the client cannot tell a timeout pick (§11.4)
 * from a pick of mine whose receipt was lost to a reconnect.
 */
export function settledChoiceText(before: MatchState, after: MatchState): string | null {
  const open = before.pendingChoice;
  if (!open || after.pendingChoice?.choiceId === open.choiceId) return null;
  if (open.kind === 'anomaly') {
    const binding = after.anomalyBinding?.choiceId === open.choiceId ? after.anomalyBinding : null;
    if (!binding) return '异常选择已结束 · 本轮未绑定异常';
    const unit = after.preparation.units.find(candidate => candidate.id === binding.unitId);
    return `异常已选定：「${anomalyDisplayName(binding.definitionId)}」${unit ? `给 ${displayUnitName(unit.definitionId)}` : ''}`;
  }
  if (open.kind === 'augment') {
    const owned = after.augments.find(augment => augment.choiceId === open.choiceId);
    return owned ? `强化已选定：「${augmentDisplayName(owned.definitionId)}」` : '强化选择已结束';
  }
  return '选择已结束';
}
