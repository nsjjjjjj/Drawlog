import { useState } from 'react';
import { signIn, signUp } from '#data';
import '../styles/login.css';

export default function Login({ inviteCode = '' }) {
  const [mode, setMode] = useState('login');
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    const trimmedEmail = email.trim();
    const trimmedNickname = nickname.trim();

    if (mode === 'signup' && (trimmedNickname.length < 2 || trimmedNickname.length > 40)) {
      setError('닉네임은 2~40자로 입력해 주세요.');
      return;
    }
    if (!trimmedEmail) {
      setError('이메일을 입력해 주세요.');
      return;
    }
    if (password.length < 6) {
      setError('비밀번호는 6자 이상 입력해 주세요.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signup') {
        await signUp({ nickname: trimmedNickname, email: trimmedEmail, password });
      } else {
        await signIn({ email: trimmedEmail, password });
      }
    } catch (err) {
      setError(err.message || (mode === 'signup' ? '회원가입을 완료하지 못했어요.' : '로그인하지 못했어요.'));
    } finally {
      setBusy(false);
    }
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setError('');
  }

  return (
    <section className="screen" aria-label={mode === 'login' ? '로그인' : '회원가입'}>
      <div className="login-wrap">
        <div className="login-box">
          <div className="login-brand">
            <div className="login-brand-row">
              <div className="login-emblem" aria-hidden="true">
                <svg width="30" height="30" viewBox="0 0 32 32" fill="none">
                  <path
                    d="M6 23.5 C10 18.5, 13 13.5, 16 11 C19 8.5, 22 9, 25.5 6.5"
                    stroke="#2563EB"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M7.5 25.5 C13.5 24, 18.5 21, 24.5 24"
                    stroke="#14161A"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <circle cx="23.5" cy="14" r="2.2" fill="#14161A" />
                </svg>
              </div>
              <span className="login-wordmark">Drawlog</span>
            </div>
            <h1>
              매일 한 주제,
              <br />
              친구들과 한 장씩
            </h1>
            <p>
              내가 오늘 그림을 올리면 친구들의 그림이 열려요.
              <br />
              가까운 친구들과 매일 가볍게 그림을 나눠보세요.
            </p>
          </div>

          {inviteCode && (
            <div className="inline-alert info" role="status">
              <span>초대 링크로 오셨어요. 로그인하면 바로 그룹에 참여할 수 있어요.</span>
            </div>
          )}

          <div className="login-mode-tabs" role="tablist" aria-label="인증 방식 선택">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`login-mode-tab ${mode === 'login' ? 'active' : ''}`}
              disabled={busy}
              onClick={() => switchMode('login')}
            >
              로그인
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={`login-mode-tab ${mode === 'signup' ? 'active' : ''}`}
              disabled={busy}
              onClick={() => switchMode('signup')}
            >
              회원가입
            </button>
          </div>

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            {mode === 'signup' && (
              <div className="field">
                <label htmlFor="auth-nickname">닉네임</label>
                <input
                  id="auth-nickname"
                  className="text-input"
                  type="text"
                  value={nickname}
                  onChange={(event) => setNickname(event.target.value)}
                  placeholder="친구들에게 보일 이름 (2~40자)"
                  autoComplete="nickname"
                  minLength={2}
                  maxLength={40}
                  required
                  disabled={busy}
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="auth-email">이메일</label>
              <input
                id="auth-email"
                className="text-input"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="이메일 주소 입력"
                autoComplete="email"
                required
                disabled={busy}
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">비밀번호</label>
              <input
                id="auth-password"
                className="text-input"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="비밀번호 6자 이상"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                minLength={6}
                required
                disabled={busy}
              />
            </div>

            {error && (
              <div className="inline-alert error" role="alert">
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="btn-primary login-submit" disabled={busy}>
              {busy
                ? mode === 'signup'
                  ? '가입하는 중…'
                  : '로그인 중…'
                : mode === 'signup'
                  ? '가입하고 시작하기'
                  : '로그인'}
            </button>
          </form>

          <p className="login-footnote">
            {mode === 'login' ? '처음이신가요?' : '이미 계정이 있나요?'}
            <button
              type="button"
              className="login-switch-btn"
              disabled={busy}
              onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
            >
              {mode === 'login' ? '계정 만들기' : '로그인하기'}
            </button>
          </p>
        </div>
      </div>
    </section>
  );
}
