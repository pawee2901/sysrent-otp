'use client';
import { useEffect, useRef, useState } from 'react';
import { parseMusic } from '@/lib/music';

/**
 * ปุ่มเพลงลอยมุมจอ (ฟังก์ชันเสริม) — เบราว์เซอร์ไม่ให้เปิดเสียงเอง ลูกค้าต้องกดเล่นก่อน
 * YouTube: สร้าง iframe ตอนกดครั้งแรก (autoplay ได้เพราะมาจากการกดของผู้ใช้) แล้วสั่งเล่น/หยุดผ่าน postMessage
 */
export function MusicPlayer({ url, title }: { url: string; title?: string }) {
  const m = parseMusic(url);
  const [on, setOn] = useState(false);
  const [started, setStarted] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const yt = useRef<HTMLIFrameElement>(null);

  useEffect(() => () => { audio.current?.pause(); }, []);
  if (!m) return null;

  const ytCmd = (func: 'playVideo' | 'pauseVideo') =>
    yt.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');

  function toggle() {
    if (!m) return;
    if (m.kind === 'audio') {
      const a = audio.current;
      if (!a) return;
      if (a.paused) { a.play().then(() => setOn(true)).catch(() => setOn(false)); } else { a.pause(); setOn(false); }
      return;
    }
    if (!started) { setStarted(true); setOn(true); return; }   // iframe โหลดพร้อม autoplay
    ytCmd(on ? 'pauseVideo' : 'playVideo'); setOn(!on);
  }

  return (
    <>
      {m.kind === 'audio' && <audio ref={audio} src={m.url} loop preload="none" onPause={() => setOn(false)} onPlay={() => setOn(true)} />}
      {m.kind === 'youtube' && started && (
        <iframe ref={yt} title="เพลงประกอบร้าน" allow="autoplay; encrypted-media"
          src={`https://www.youtube-nocookie.com/embed/${m.id}?autoplay=1&loop=1&playlist=${m.id}&controls=0&enablejsapi=1&playsinline=1`}
          style={{ position: 'fixed', width: 1, height: 1, left: -10, bottom: -10, opacity: 0, pointerEvents: 'none', border: 0 }} />
      )}
      <button type="button" className={`music-fab${on ? ' on' : ''}`} onClick={toggle} aria-pressed={on} aria-label={on ? 'หยุดเพลง' : 'เปิดเพลง'}>
        <span className="music-disc" aria-hidden="true">{on ? '♫' : '♪'}</span>
        <span className="music-txt">{on ? (title || 'กำลังเล่นเพลง') : 'เปิดเพลง'}</span>
        {on && <span className="music-bars" aria-hidden="true"><i /><i /><i /></span>}
      </button>
    </>
  );
}
