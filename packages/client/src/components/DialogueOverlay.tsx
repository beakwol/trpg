import { useEffect } from 'react';
import { assetUrl } from '../api';
import { useRoomStore } from '../state/roomStore';

const DIALOGUE_MS = 6000;

/**
 * 대사 창: dialogueEnabled 채널의 채팅을 화면(맵 영역) 중앙 하단에
 * 비주얼노벨식 텍스트 창으로 출력. 발화자 아바타·별명 함께 표시.
 */
export default function DialogueOverlay() {
  const dialogue = useRoomStore((s) => s.dialogue);
  const clearDialogue = useRoomStore((s) => s.clearDialogue);

  useEffect(() => {
    if (!dialogue) return;
    const timer = setTimeout(clearDialogue, DIALOGUE_MS);
    return () => clearTimeout(timer);
  }, [dialogue, clearDialogue]);

  if (!dialogue) return null;

  return (
    <div className="dialogue-overlay" onClick={clearDialogue}>
      {dialogue.senderAvatar && (
        <img className="dialogue-avatar" src={assetUrl(dialogue.senderAvatar)!} alt={dialogue.senderName} />
      )}
      <div className="dialogue-text">
        <span className="dialogue-name">{dialogue.senderName}</span>
        <p className="dialogue-body">{dialogue.body}</p>
      </div>
    </div>
  );
}
