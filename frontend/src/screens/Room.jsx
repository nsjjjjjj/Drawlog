import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  MessageCircle,
  Pencil,
  UserPlus,
} from 'lucide-react';
import {
  downloadImage,
  downloadStrokes,
  getFeed,
  getFeedDates,
  getGroup,
  saveDrawing,
  watchGroup,
} from '#data';
import Avatar from '../components/Avatar.jsx';
import DateNavigator from '../components/DateNavigator.jsx';
import GroupMenuModal from '../components/GroupMenuModal.jsx';
import { ErrorState, LoadingState } from '../components/StateView.jsx';
import { visibleMembers } from '../groupMembers.js';
import { formatTime } from '../utils.js';
import Chat from './Chat.jsx';
import Vote from './Vote.jsx';
import Viewer from './Viewer.jsx';
import Studio from './Studio.jsx';
import '../styles/room.css';

export default function Room({
  groupId,
  initialGroup = null,
  me,
  subScreen = 'room', // 'room' | 'chat' | 'vote' | 'viewer' | 'studio'
  viewerDrawingId = null,
  routeDate = null,
  onNavigate,
  onBackToLobby,
  onGroupsChanged,
}) {
  const [group, setGroup] = useState(initialGroup);
  const [groupLoading, setGroupLoading] = useState(!initialGroup);
  const [groupError, setGroupError] = useState('');

  const [today, setToday] = useState(me?.today || '');
  // The address decides the day; without one it is always the server's today.
  const date = routeDate || today;
  const [recordDates, setRecordDates] = useState([]);
  const [feed, setFeed] = useState(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState('');

  const [chatRefreshSignal, setChatRefreshSignal] = useState(0);
  const [chatQuote, setChatQuote] = useState(null);
  const [groupMenu, setGroupMenu] = useState({ open: false, view: 'main' });

  const groupReqRef = useRef(0);
  const feedReqRef = useRef(0);
  const datesReqRef = useRef(0);

  // Keep group synced when initialGroup updates from lobby list
  useEffect(() => {
    if (initialGroup && String(initialGroup.id) === String(groupId)) {
      setGroup(initialGroup);
      setGroupLoading(false);
    }
  }, [initialGroup, groupId]);

  // Reset per-group state when switching groups
  useEffect(() => {
    setFeed(null);
    setRecordDates([]);
    setFeedError('');
    setGroupError('');
    setChatQuote(null);
    setGroupMenu({ open: false, view: 'main' });
  }, [groupId]);

  const loadGroupInfo = useCallback(async () => {
    if (!groupId) return;
    const reqId = ++groupReqRef.current;
    setGroupLoading((prev) => prev && !group);
    try {
      const next = await getGroup(groupId);
      if (groupReqRef.current !== reqId) return;
      setGroup(next);
      setGroupError('');
    } catch (err) {
      if (groupReqRef.current !== reqId) return;
      setGroupError(err.message || '그룹 정보를 불러오지 못했어요.');
    } finally {
      if (groupReqRef.current === reqId) setGroupLoading(false);
    }
  }, [groupId]);

  const loadDates = useCallback(async () => {
    if (!groupId) return;
    const reqId = ++datesReqRef.current;
    try {
      const dates = await getFeedDates(groupId);
      if (datesReqRef.current !== reqId) return;
      setRecordDates(Array.isArray(dates) ? dates : []);
    } catch {
      // Non-fatal: calendar still offers server today
    }
  }, [groupId]);

  const loadFeed = useCallback(
    async (targetDate, { silent = false } = {}) => {
      if (!groupId || !targetDate) return;
      const reqId = ++feedReqRef.current;
      if (!silent) {
        setFeedLoading(true);
        setFeedError('');
      }
      try {
        const next = await getFeed(groupId, targetDate);
        if (feedReqRef.current !== reqId) return;
        setFeed(next);
        if (next?.today) setToday(next.today);
        setFeedError('');
      } catch (err) {
        if (feedReqRef.current !== reqId) return;
        setFeedError(err.message || '그림 피드를 불러오지 못했어요.');
      } finally {
        if (feedReqRef.current === reqId) setFeedLoading(false);
      }
    },
    [groupId],
  );

  useEffect(() => {
    loadGroupInfo();
    loadDates();
  }, [loadGroupInfo, loadDates]);

  useEffect(() => {
    if (date) loadFeed(date, { silent: false });
  }, [date, loadFeed]);

  const dateRef = useRef(date);
  dateRef.current = date;

  // Live updates via watchGroup
  useEffect(() => {
    if (!groupId) return undefined;
    return watchGroup(groupId, (kind) => {
      if (kind === 'chat' || kind === 'all') {
        setChatRefreshSignal((n) => n + 1);
      }
      if (kind === 'feed' || kind === 'all') {
        if (dateRef.current) loadFeed(dateRef.current, { silent: true });
        loadDates();
        onGroupsChanged?.();
      }
      if (kind === 'members' || kind === 'all') {
        loadGroupInfo();
        if (kind === 'members' && dateRef.current) loadFeed(dateRef.current, { silent: true });
        if (kind === 'members') onGroupsChanged?.();
      }
    });
  }, [groupId, loadFeed, loadDates, loadGroupInfo, onGroupsChanged]);

  const effectiveToday = feed?.today || today || me?.today || '';
  const isToday = Boolean(effectiveToday && date === effectiveToday);
  const feedReadyForDate = Boolean(!feedLoading && feed && feed.date === date);

  const feedMembers = useMemo(
    () => visibleMembers(feed?.members?.length ? feed.members : group?.members || []),
    [feed?.members, group?.members],
  );

  const myMember = useMemo(
    () => feedMembers.find((m) => String(m.userId) === String(me?.id)) || null,
    [feedMembers, me?.id],
  );
  const myDrawing = myMember?.drawing || null;
  const mySubmitted = Boolean(feed?.submitted || myDrawing);
  const isFeedLocked = Boolean(isToday && feed?.feedLocked && !mySubmitted);

  const unlockedItems = useMemo(
    () =>
      feedMembers
        .filter((member) => Boolean(member.drawing))
        .map((member) => ({ member, drawing: member.drawing })),
    [feedMembers],
  );

  const quotableDrawings = useMemo(
    () =>
      unlockedItems.map(({ member, drawing }) => ({
        drawingId: drawing.id,
        nickname: member.nickname,
        topic: feed?.dailyTopic?.text || '',
        imageUrl: drawing.imageUrl,
      })),
    [unlockedItems, feed?.dailyTopic?.text],
  );

  const submittedCount = feedMembers.filter((m) => m.submitted || m.drawing).length;
  const otherSubmittedCount = feedMembers.filter(
    (m) => String(m.userId) !== String(me?.id) && (m.submitted || m.drawing),
  ).length;

  const canOpenStudio = Boolean(isToday && feedReadyForDate && feed?.dailyTopic);

  // Keep what the editor was opened with: midnight or an edit from another device must not close or
  // reset a drawing in progress. The server still refuses a late or conflicting save.
  const studioRef = useRef(null);
  if (subScreen !== 'studio' || studioRef.current?.groupId !== groupId) studioRef.current = null;
  if (subScreen === 'studio' && !studioRef.current && canOpenStudio) {
    studioRef.current = { groupId, topic: feed.dailyTopic, today: effectiveToday, existingDrawing: myDrawing };
  }
  const studio = studioRef.current;

  function handleDateChange(nextDate) {
    if (!nextDate || nextDate === date) return;
    onNavigate?.({
      screen: 'room',
      groupId,
      date: nextDate === effectiveToday ? null : nextDate,
    });
  }

  function handleOpenStudio() {
    if (!canOpenStudio) return;
    onNavigate?.({ screen: 'studio', groupId });
  }

  function handleOpenViewer(drawingId) {
    onNavigate?.({
      screen: 'viewer',
      groupId,
      drawingId,
      date: isToday ? null : date,
    });
  }

  function handleQuoteDrawing(target) {
    setChatQuote(target);
    const isDesktopDocked = window.matchMedia?.('(min-width: 1024px) and (min-height: 520px)').matches;
    if (isDesktopDocked) {
      onNavigate?.({ screen: 'room', groupId, date: isToday ? null : date });
    } else {
      onNavigate?.({ screen: 'chat', groupId, date: isToday ? null : date });
    }
  }

  function handleOpenQuotedFromChat(drawingId) {
    if (unlockedItems.some((item) => String(item.drawing.id) === String(drawingId))) {
      handleOpenViewer(drawingId);
      return true;
    }
    return false; // From another day: the chat shows the quoted picture itself.
  }

  // Group error screen (e.g. NOT_GROUP_MEMBER)
  if (groupLoading && !group) {
    return (
      <section className="screen" aria-label="그룹방 불러오는 중">
        <div className="app-shell">
          <header className="topbar">
            <button type="button" className="icon-btn" aria-label="로비로 돌아가기" onClick={onBackToLobby}>
              <ChevronLeft size={22} strokeWidth={1.75} />
            </button>
          </header>
          <LoadingState label="그룹방을 불러오는 중…" />
        </div>
      </section>
    );
  }

  if (groupError && !group) {
    return (
      <section className="screen" aria-label="그룹방 오류">
        <div className="app-shell">
          <header className="topbar">
            <button type="button" className="icon-btn" aria-label="로비로 돌아가기" onClick={onBackToLobby}>
              <ChevronLeft size={22} strokeWidth={1.75} />
            </button>
          </header>
          <ErrorState message={groupError} onRetry={loadGroupInfo} />
        </div>
      </section>
    );
  }

  // Sub-screens
  if (subScreen === 'chat') {
    return (
      <Chat
        group={group}
        me={me}
        docked={false}
        refreshSignal={chatRefreshSignal}
        quoteTarget={chatQuote}
        quotableDrawings={quotableDrawings}
        onClearQuote={() => setChatQuote(null)}
        onSelectQuote={(item) => setChatQuote(item)}
        onOpenQuotedDrawing={handleOpenQuotedFromChat}
        onBack={() => onNavigate?.({ screen: 'room', groupId, date: isToday ? null : date })}
      />
    );
  }

  if (subScreen === 'vote') {
    return (
      <Vote
        group={group}
        onBack={() => onNavigate?.({ screen: 'room', groupId, date: isToday ? null : date })}
      />
    );
  }

  if (subScreen === 'viewer') {
    if (feedLoading && !feed) {
      return (
        <section className="viewer-screen" aria-label="그림 불러오는 중">
          <LoadingState label="그림을 불러오는 중…" />
        </section>
      );
    }
    return (
      <Viewer
        items={unlockedItems}
        currentDrawingId={viewerDrawingId}
        topicText={feed?.dailyTopic?.text || ''}
        meId={me?.id}
        onClose={() => onNavigate?.({ screen: 'room', groupId, date: isToday ? null : date })}
        onQuote={handleQuoteDrawing}
        onShareChanged={() => loadFeed(date, { silent: true })}
        onChangeDrawing={(nextId) =>
          onNavigate?.({
            screen: 'viewer',
            groupId,
            drawingId: nextId,
            date: isToday ? null : date,
          }, { replace: true })
        }
      />
    );
  }

  if (subScreen === 'studio') {
    if (!studio) {
      return (
        <section className="screen" aria-label="그리기 준비 중">
          <header className="topbar">
            <button
              type="button"
              className="icon-btn"
              aria-label="그룹방으로 돌아가기"
              onClick={() => onNavigate?.({ screen: 'room', groupId })}
            >
              <ChevronLeft size={22} strokeWidth={1.75} />
            </button>
          </header>
          {feedError ? (
            <ErrorState message={feedError} onRetry={() => loadFeed(date)} />
          ) : (
            <LoadingState label="오늘 주제를 불러오는 중…" />
          )}
        </section>
      );
    }

    return (
      <Studio
        me={me}
        group={group}
        topic={studio.topic}
        today={studio.today}
        existingDrawing={studio.existingDrawing}
        saveDrawing={saveDrawing}
        downloadStrokes={downloadStrokes}
        downloadImage={downloadImage}
        onClose={() => onNavigate?.({ screen: 'room', groupId })}
        onSaved={async () => {
          await Promise.all([loadFeed(effectiveToday, { silent: false }), loadDates(), onGroupsChanged?.()]);
          onNavigate?.({ screen: 'room', groupId });
        }}
      />
    );
  }

  const hasInviteSlot = group && feedMembers.length < (group.maxMembers || 12);

  return (
    <section className="room-screen" aria-label={isFeedLocked ? '그룹방 제출 전 잠금' : '그룹방'}>
      <div className="room-shell">
        <header className="topbar bordered">
          <div className="topbar-left">
            <button type="button" className="icon-btn" aria-label="로비로 돌아가기" onClick={onBackToLobby}>
              <ChevronLeft size={22} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="group-picker"
              aria-label={`${group?.name || '그룹'} 메뉴 열기`}
              onClick={() => setGroupMenu({ open: true, view: 'main' })}
            >
              <span>{group?.name}</span>
              <ChevronDown size={16} strokeWidth={1.75} color="var(--text-secondary)" />
            </button>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="icon-btn room-chat-mobile-btn"
              aria-label="그룹 채팅"
              onClick={() => onNavigate?.({ screen: 'chat', groupId, date: isToday ? null : date })}
            >
              <MessageCircle size={21} strokeWidth={1.75} />
            </button>
          </div>
        </header>

        <div className="room-body">
          <div className="room-main">
            <DateNavigator
              date={date}
              today={effectiveToday}
              recordDates={recordDates}
              loading={feedLoading}
              onChange={handleDateChange}
            />

            <div className="topic-hero">
              <span className="topic-kicker num">
                {isToday ? '오늘의 주제' : '그날의 주제'}
                {feed && !feedLoading && submittedCount > 0 ? ` · ${submittedCount}명 제출` : ''}
              </span>
              <h1 className="topic-title">
                {feedLoading && !feed
                  ? '주제를 불러오는 중…'
                  : feed?.dailyTopic?.text || (isToday ? '오늘의 주제를 준비 중이에요' : '이 날의 기록이 없어요')}
              </h1>
              <button
                type="button"
                className="topic-sublink"
                onClick={() => onNavigate?.({ screen: 'vote', groupId, date: isToday ? null : date })}
              >
                내일 주제 정하기
                <ChevronRight size={16} strokeWidth={1.75} />
              </button>
            </div>

            {feedLoading && !feed ? (
              <LoadingState label="그림을 불러오는 중…" />
            ) : feedError ? (
              <ErrorState message={feedError} onRetry={() => loadFeed(date)} />
            ) : (
              <>
                {isFeedLocked && (
                  <div className="lock-notice" role="status">
                    <Lock size={18} strokeWidth={1.75} color="var(--text-primary)" style={{ flexShrink: 0 }} />
                    <span>
                      {otherSubmittedCount > 0
                        ? `친구 ${otherSubmittedCount}명이 이미 그림을 올렸어요. 내 그림을 제출하면 모두 바로 열립니다.`
                        : '오늘의 첫 그림을 그려 친구들에게 먼저 보여주세요.'}
                    </span>
                  </div>
                )}

                <main className="gallery-wrap">
                  <div className="gallery-grid">
                    {feedMembers.map((member) => {
                      const isMe = String(member.userId) === String(me?.id);
                      const hasDrawing = Boolean(member.drawing);
                      const isSubmitted = Boolean(member.submitted || hasDrawing);
                      const isLockedTile = Boolean(isFeedLocked && !isMe && isSubmitted);

                      return (
                        <article className="art-item" key={member.userId}>
                          {hasDrawing && !isLockedTile ? (
                            <button
                              type="button"
                              className="art-frame"
                              aria-label={`${member.nickname}의 그림 크게 보기`}
                              onClick={() => handleOpenViewer(member.drawing.id)}
                            >
                              <img
                                src={member.drawing.imageUrl}
                                alt={`${member.nickname}의 그림`}
                                loading="lazy"
                                decoding="async"
                              />
                            </button>
                          ) : isLockedTile ? (
                            <div className="art-frame locked" aria-label={`${member.nickname}의 그림 잠김`}>
                              <div className="locked-icon-circle" aria-hidden="true">
                                <Lock size={19} strokeWidth={1.75} />
                              </div>
                              <span className="locked-caption">제출하면 열려요</span>
                            </div>
                          ) : isMe && isToday ? (
                            <button
                              type="button"
                              className="art-frame empty-slot interactive"
                              disabled={!canOpenStudio}
                              onClick={handleOpenStudio}
                            >
                              <Pencil size={24} strokeWidth={1.75} />
                              <span>내 그림 자리</span>
                            </button>
                          ) : (
                            <div className="art-frame empty-slot">
                              <span>아직 그림이 없어요</span>
                            </div>
                          )}

                          <div className="art-meta">
                            <div className="art-author">
                              <Avatar
                                name={member.nickname}
                                url={member.avatarUrl}
                                size="sm"
                                seed={member.userId}
                              />
                              <div className="art-author-text">
                                <span className="art-name">
                                  {member.nickname}
                                  {isMe ? ' (나)' : ''}
                                </span>
                                <span className="art-time num">
                                  {hasDrawing
                                    ? formatTime(member.drawing.submittedAt)
                                    : isLockedTile
                                      ? '제출 완료'
                                      : isMe && isToday
                                        ? '아직 제출 전'
                                        : '미제출'}
                                </span>
                              </div>
                            </div>

                            {hasDrawing && !isLockedTile && (
                              <button
                                type="button"
                                className="quote-btn"
                                aria-label={`${member.nickname} 그림 채팅에 인용`}
                                onClick={() =>
                                  handleQuoteDrawing({
                                    drawingId: member.drawing.id,
                                    nickname: member.nickname,
                                    topic: feed?.dailyTopic?.text || '',
                                    imageUrl: member.drawing.imageUrl,
                                  })
                                }
                              >
                                <MessageCircle size={18} strokeWidth={1.75} />
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}

                    {hasInviteSlot && (
                      <div className="art-item">
                        <button
                          type="button"
                          className="art-frame empty-slot interactive"
                          onClick={() => setGroupMenu({ open: true, view: 'invite' })}
                        >
                          <UserPlus size={24} strokeWidth={1.75} />
                          <span>친구 초대</span>
                        </button>
                        <div className="art-meta">
                          <div className="art-author-text">
                            <span className="art-name" style={{ color: 'var(--text-secondary)' }}>
                              빈 자리
                            </span>
                            <span className="art-time num">
                              {feedMembers.length} / {group.maxMembers}명
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </main>

                {isToday && (
                  <div className="sticky-cta">
                    <div className="sticky-cta-inner">
                      {!mySubmitted ? (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={!canOpenStudio}
                          onClick={handleOpenStudio}
                        >
                          <Pencil size={18} strokeWidth={1.75} />
                          내 그림 그리고 친구 그림 보기
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="cta-surface-btn"
                            disabled={!canOpenStudio}
                            onClick={handleOpenStudio}
                          >
                            <Pencil size={17} strokeWidth={1.75} />
                            내 그림 수정하기
                          </button>
                          <button
                            type="button"
                            className="cta-surface-btn"
                            onClick={() => setGroupMenu({ open: true, view: 'invite' })}
                          >
                            <UserPlus size={17} strokeWidth={1.75} />
                            친구 초대
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Desktop docked chat panel */}
          <aside className="room-docked-chat" aria-label="그룹 채팅">
            <Chat
              group={group}
              me={me}
              docked
              refreshSignal={chatRefreshSignal}
              quoteTarget={chatQuote}
              quotableDrawings={quotableDrawings}
              onClearQuote={() => setChatQuote(null)}
              onSelectQuote={(item) => setChatQuote(item)}
              onOpenQuotedDrawing={handleOpenQuotedFromChat}
            />
          </aside>
        </div>
      </div>

      <GroupMenuModal
        open={groupMenu.open}
        initialView={groupMenu.view}
        group={group}
        me={me}
        onClose={() => setGroupMenu({ open: false, view: 'main' })}
        onGroupUpdated={async () => {
          await Promise.all([loadGroupInfo(), onGroupsChanged?.()]);
        }}
        onLeftGroup={async () => {
          await onGroupsChanged?.();
          onBackToLobby?.();
        }}
      />
    </section>
  );
}
