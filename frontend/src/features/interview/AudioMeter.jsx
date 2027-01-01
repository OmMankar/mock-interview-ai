import { useImperativeHandle, useRef } from 'react';

// Update just the meter when audio arrives, without rerendering the interview.
export function AudioMeter({ ref }) {
  const bars = useRef(null);
  useImperativeHandle(ref, () => ({
    level(rms) {
      const list = bars.current;
      for (let i = 1; i < list.children.length; i++) {
        list.children[i - 1].style.height = list.children[i].style.height;
      }
      list.lastElementChild.style.height = Math.max(3, Math.min(100, rms * 600)) + '%';
    },
    pcm(buffer) {
      const samples = new Int16Array(buffer);
      let sum = 0;
      for (const sample of samples) sum += (sample / 32768) ** 2;
      this.level(Math.sqrt(sum / samples.length));
    },
  }), []);
  return <div className="audio-meter" ref={bars} aria-hidden="true">
    {Array.from({length: 20}, (_, i) => <i key={i} />)}
  </div>;
}
