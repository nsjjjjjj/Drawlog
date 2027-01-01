import { avatarTone } from '../utils.js';

export default function Avatar({ name = '?', url = null, size = '', seed }) {
  const letter = (name || '?').trim().slice(0, 1) || '?';
  const tone = avatarTone(seed ?? name);
  const sizeClass = size ? `avatar-${size}` : '';
  return (
    <span className={`avatar ${sizeClass} avatar-tone-${tone}`} aria-hidden={!url ? 'true' : undefined}>
      {url ? <img src={url} alt={`${name} 프로필`} loading="lazy" decoding="async" /> : letter}
    </span>
  );
}
