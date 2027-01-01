import { useEffect, useRef, useState } from 'react';

export function LiveTranscript({ live, recording }) {
  const box = useRef(null);
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    if (follow) box.current.scrollTop = box.current.scrollHeight;
  }, [live, follow]);
  return <section className="card my-4 p-5">
    <h3 className="font-semibold mb-2">Your live transcript</h3>
    <div ref={box} className="live-text" tabIndex={0} role="region" aria-label="Live transcript"
      onScroll={({ currentTarget: el }) => setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24)}>
      {live || (recording ? 'Listening…' : 'Your words will appear here as you speak.')}
    </div>
    {!follow && <button className="text-indigo-700 mt-2" onClick={() => setFollow(true)}>Jump to latest words ↓</button>}
  </section>;
}
