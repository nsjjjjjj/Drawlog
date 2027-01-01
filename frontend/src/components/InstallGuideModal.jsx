import Modal from './Modal.jsx';
import { detectInstallGuideMode } from '../utils.js';

export default function InstallGuideModal({ open, hasPrompt, onInstall, onClose, onDismiss }) {
  const mode = detectInstallGuideMode(hasPrompt);
  const canDismiss = mode !== 'inApp' && mode !== 'standalone';
  const canInstall = mode === 'androidChromePrompt' || mode === 'browserPrompt';

  const content = {
    standalone: {
      title: '이미 앱처럼 실행 중이에요',
      body: ['홈 화면에서 실행 중이라 추가 설치 안내가 필요 없어요.'],
    },
    inApp: {
      title: '브라우저에서 열어주세요',
      body: [
        '현재 앱 내부 브라우저에서 열려 있어요.',
        'Drawlog를 홈 화면에 추가하려면 Safari, Chrome 또는 Samsung Internet에서 열어주세요.',
      ],
    },
    iosSafari: {
      title: 'Drawlog를 홈 화면에 추가해 보세요',
      steps: [
        '하단 공유 버튼을 눌러주세요.',
        '“홈 화면에 추가”를 선택해 주세요.',
        '추가를 누르면 앱처럼 바로 열 수 있어요.',
      ],
    },
    androidChromePrompt: {
      title: 'Drawlog를 홈 화면에 추가해 보세요',
      body: ['아래 앱 설치 버튼을 누르면 Drawlog를 홈 화면에 추가할 수 있어요.'],
    },
    androidChromeManual: {
      title: 'Drawlog를 홈 화면에 추가해 보세요',
      body: ['Chrome 메뉴에서 “앱 설치” 또는 “홈 화면에 추가”를 선택해 주세요.'],
    },
    samsung: {
      title: 'Drawlog를 홈 화면에 추가해 보세요',
      body: ['브라우저 메뉴에서 “현재 페이지 추가”를 누른 뒤 홈 화면을 선택해 주세요.'],
    },
    browserPrompt: {
      title: 'Drawlog를 홈 화면에 추가해 보세요',
      body: ['아래 앱 설치 버튼을 누르면 Drawlog를 홈 화면에 추가할 수 있어요.'],
    },
    default: {
      title: 'Drawlog를 홈 화면에 추가해 보세요',
      body: ['브라우저 메뉴에서 “앱 설치” 또는 “홈 화면에 추가”를 찾아 선택해 주세요.'],
    },
  }[mode];

  return (
    <Modal
      open={open}
      title={content.title}
      ariaLabel="홈 화면 설치 안내"
      onClose={onClose}
      footer={
        <>
          {canDismiss && (
            <button type="button" className="btn-ghost" onClick={onDismiss}>
              다시 보지 않기
            </button>
          )}
          <button type="button" className="btn-subtle" onClick={onClose}>
            닫기
          </button>
          {canInstall && (
            <button type="button" className="btn-primary compact" onClick={onInstall}>
              앱 설치
            </button>
          )}
        </>
      }
    >
      {content.steps ? (
        <ol className="install-steps">
          {content.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : (
        <div className="install-copy">
          {content.body.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {mode === 'inApp' && (
        <ul className="install-browsers">
          <li>Safari</li>
          <li>Chrome</li>
          <li>Samsung Internet</li>
        </ul>
      )}
    </Modal>
  );
}
