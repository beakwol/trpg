import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { C2S, extractRollCommand, type Channel, type ChannelKind, type ChatMessage } from '@trpg/shared';
import { assetUrl } from '../api';
import { useRoomStore } from '../state/roomStore';
import i18n from '../i18n';

const QUICK_DICE = ['1d4', '1d6', '1d8', '1d10', '1d12', '1d20', '1d100', '2d10', 'coin'];
const KINDS: ChannelKind[] = ['info', 'talk', 'command'];

function MessageRow({ m }: { m: ChatMessage }) {
  const { t } = useTranslation();
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' }).format(
    new Date(m.createdAt),
  );
  if (m.kind === 'dice' && m.dice) {
    return (
      <div className="msg dice-card">
        <div className="msg-head">
          {m.senderAvatar && <img className="msg-avatar" src={assetUrl(m.senderAvatar)!} alt="" />}
          <b>{m.senderName}</b>
          <span className="time">{time}</span>
          {m.dice.secret && <span className="secret-badge">{t('chat.secretBadge')}</span>}
        </div>
        <div className="dice-body">
          <code>{m.dice.expression}</code>
          {m.dice.rolls.map((r, i) => (
            <span key={i} className="dice-values">
              {r.isCoin
                ? r.values.map((v) => (v === 1 ? t('dice.coinHead') : t('dice.coinTail'))).join(', ')
                : `${r.count}d${r.sides} [${r.values.join(', ')}]`}
            </span>
          ))}
          <span className="dice-total">
            {t('chat.diceTotal')} <b>{m.dice.total}</b>
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className={m.kind === 'system' ? 'msg system' : 'msg'}>
      <div className="msg-head">
        {m.senderAvatar && <img className="msg-avatar" src={assetUrl(m.senderAvatar)!} alt="" />}
        <b>{m.senderName}</b>
        <span className="time">{time}</span>
      </div>
      <div className="msg-body">{m.body}</div>
    </div>
  );
}

export default function ChatPanel() {
  const { t } = useTranslation();
  const you = useRoomStore((s) => s.you);
  const players = useRoomStore((s) => s.players);
  const channels = useRoomStore((s) => s.channels);
  const messages = useRoomStore((s) => s.messages);
  const unread = useRoomStore((s) => s.unread);
  const activeChannelId = useRoomStore((s) => s.activeChannelId);
  const setActiveChannel = useRoomStore((s) => s.setActiveChannel);
  const send = useRoomStore((s) => s.send);
  const lastError = useRoomStore((s) => s.lastError);
  const clearError = useRoomStore((s) => s.clearError);

  const [input, setInput] = useState('');
  const [secret, setSecret] = useState(false);
  const [dice, setDice] = useState('1d20');
  const [showCreate, setShowCreate] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<ChannelKind>('talk');
  const [newDialogue, setNewDialogue] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const active = channels.find((c) => c.id === activeChannelId) ?? null;
  const activeMessages = active ? (messages[active.id] ?? []) : [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [activeMessages.length, activeChannelId]);

  useEffect(() => {
    if (lastError) {
      const timer = setTimeout(clearError, 3000);
      return () => clearTimeout(timer);
    }
  }, [lastError, clearError]);

  if (!you) return null;
  const isGm = you.role === 'gm';

  const submit = () => {
    const text = input.trim();
    if (!text || !active) return;
    const expr = extractRollCommand(text);
    if (expr) send(C2S.DiceRoll, { expression: expr, channelId: active.id, secret: secret && isGm });
    else send(C2S.ChatSend, { channelId: active.id, body: text });
    setInput('');
  };

  const quickRoll = () => {
    if (!active) return;
    send(C2S.DiceRoll, { expression: dice, channelId: active.id, secret: secret && isGm });
  };

  const createChannel = () => {
    if (!newName.trim()) return;
    send(C2S.ChannelCreate, { name: newName.trim(), kind: newKind, dialogueEnabled: newDialogue });
    setNewName('');
    setNewDialogue(false);
    setShowCreate(false);
  };

  const errorText =
    lastError === 'invalid_expression'
      ? t('chat.invalidExpression')
      : lastError === 'forbidden'
        ? t('chat.noPostPermission')
        : lastError
          ? t('common.error')
          : null;

  return (
    <aside className="chat-panel">
      <div className="chat-tabs">
        {channels.map((c) => (
          <button
            key={c.id}
            className={c.id === activeChannelId ? 'chat-tab active' : 'chat-tab'}
            onClick={() => setActiveChannel(c.id)}
            title={t(`chat.kind.${c.kind}`)}
          >
            <span className={`kind-dot ${c.kind}`} />
            {c.name}
            {(unread[c.id] ?? 0) > 0 && <span className="unread">{unread[c.id]}</span>}
          </button>
        ))}
        <button className="chat-tab add" onClick={() => setShowCreate((v) => !v)} title={t('chat.addChannel')}>
          +
        </button>
        {isGm && active && (
          <button className="chat-tab gear" onClick={() => setShowSettings((v) => !v)} title={t('chat.channelSettings')}>
            ⚙
          </button>
        )}
      </div>

      {showCreate && (
        <div className="chat-form">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t('chat.channelName')} />
          <select value={newKind} onChange={(e) => setNewKind(e.target.value as ChannelKind)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`chat.kind.${k}`)}
              </option>
            ))}
          </select>
          <label className="secret-toggle">
            <input type="checkbox" checked={newDialogue} onChange={(e) => setNewDialogue(e.target.checked)} />
            {t('chat.dialogueEnabled')}
          </label>
          <button onClick={createChannel}>{t('chat.addChannel')}</button>
        </div>
      )}

      {showSettings && active && isGm && (
        <ChannelSettings
          channel={active}
          players={players.filter((p) => p.role !== 'gm')}
          onClose={() => setShowSettings(false)}
        />
      )}

      <div className="chat-messages">
        {activeMessages.map((m) => (
          <MessageRow key={m.id} m={m} />
        ))}
        <div ref={endRef} />
      </div>

      {errorText && <div className="error-banner small">{errorText}</div>}

      <div className="chat-input-row">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit();
          }}
          placeholder={t('chat.placeholder')}
        />
        <button onClick={submit}>{t('chat.send')}</button>
      </div>
      <div className="chat-dice-row">
        <select value={dice} onChange={(e) => setDice(e.target.value)}>
          {QUICK_DICE.map((d) => (
            <option key={d} value={d}>
              {d === 'coin' ? t('dice.coin') : d}
            </option>
          ))}
        </select>
        <button onClick={quickRoll}>{t('chat.roll')}</button>
        {isGm && (
          <label className="secret-toggle">
            <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />
            {t('chat.secretRoll')}
          </label>
        )}
      </div>
    </aside>
  );
}

function ChannelSettings({
  channel,
  players,
  onClose,
}: {
  channel: Channel;
  players: { memberId: string; nickname: string }[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const send = useRoomStore((s) => s.send);
  const channels = useRoomStore((s) => s.channels);
  const [name, setName] = useState(channel.name);
  const [kind, setKind] = useState<ChannelKind>(channel.kind);
  const [viewAll, setViewAll] = useState(channel.viewerIds === null);
  const [viewSel, setViewSel] = useState<Set<string>>(new Set(channel.viewerIds ?? []));
  const [postAll, setPostAll] = useState(channel.posterIds === null);
  const [postSel, setPostSel] = useState<Set<string>>(new Set(channel.posterIds ?? []));
  const [dialogueEnabled, setDialogueEnabled] = useState(!!channel.dialogueEnabled);

  useEffect(() => {
    setName(channel.name);
    setKind(channel.kind);
    setViewAll(channel.viewerIds === null);
    setViewSel(new Set(channel.viewerIds ?? []));
    setPostAll(channel.posterIds === null);
    setPostSel(new Set(channel.posterIds ?? []));
    setDialogueEnabled(!!channel.dialogueEnabled);
  }, [channel]);

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setter(next);
  };

  const apply = () => {
    send(C2S.ChannelUpdate, {
      channelId: channel.id,
      patch: {
        name,
        kind,
        viewerIds: viewAll ? null : [...viewSel],
        posterIds: postAll ? null : [...postSel],
        dialogueEnabled,
      },
    });
    onClose();
  };

  const remove = () => {
    if (channels.length <= 1) return;
    if (window.confirm(t('chat.deleteChannelConfirm'))) {
      send(C2S.ChannelDelete, { channelId: channel.id });
      onClose();
    }
  };

  const scopeEditor = (
    all: boolean,
    setAll: (v: boolean) => void,
    sel: Set<string>,
    setSel: (s: Set<string>) => void,
    label: string,
  ) => (
    <div className="scope-editor">
      <span className="scope-label">{label}</span>
      <label>
        <input type="radio" checked={all} onChange={() => setAll(true)} /> {t('chat.scopeAll')}
      </label>
      <label>
        <input type="radio" checked={!all} onChange={() => setAll(false)} /> {t('chat.scopeSelected')}
      </label>
      {!all &&
        players.map((p) => (
          <label key={p.memberId} className="indent">
            <input type="checkbox" checked={sel.has(p.memberId)} onChange={() => toggle(sel, setSel, p.memberId)} />
            {p.nickname}
          </label>
        ))}
    </div>
  );

  return (
    <div className="chat-form settings">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('chat.channelName')} />
      <select value={kind} onChange={(e) => setKind(e.target.value as ChannelKind)}>
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`chat.kind.${k}`)}
          </option>
        ))}
      </select>
      {scopeEditor(viewAll, setViewAll, viewSel, setViewSel, t('chat.viewScope'))}
      {scopeEditor(postAll, setPostAll, postSel, setPostSel, t('chat.postScope'))}
      <label className="secret-toggle">
        <input type="checkbox" checked={dialogueEnabled} onChange={(e) => setDialogueEnabled(e.target.checked)} />
        {t('chat.dialogueEnabled')}
      </label>
      <div className="row">
        <button onClick={apply}>{t('object.apply')}</button>
        <button className="danger" onClick={remove} disabled={channels.length <= 1}>
          {t('chat.deleteChannel')}
        </button>
        <button className="ghost" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </div>
  );
}
