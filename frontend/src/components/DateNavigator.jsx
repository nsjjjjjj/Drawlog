import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatShortDate, monthDates, monthKey, shiftMonth } from '../utils.js';

export default function DateNavigator({ date, today, recordDates = [], loading = false, onChange }) {
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => monthKey(date || today || '2027-01-01'));
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);

  const selectableDates = useMemo(() => {
    const merged = new Set(recordDates);
    if (today) merged.add(today);
    return Array.from(merged)
      .filter((d) => !today || d <= today)
      .sort();
  }, [recordDates, today]);

  const selectableSet = useMemo(() => new Set(selectableDates), [selectableDates]);

  const prevDate = useMemo(() => {
    const before = selectableDates.filter((d) => d < date);
    return before.length ? before[before.length - 1] : null;
  }, [selectableDates, date]);

  const nextDate = useMemo(() => selectableDates.find((d) => d > date) || null, [selectableDates, date]);

  useEffect(() => {
    if (date) setVisibleMonth(monthKey(date));
  }, [date]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onClickOutside = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  function selectDate(next) {
    if (!next || !selectableSet.has(next) || loading) return;
    onChange(next);
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div className="date-bar-wrap" ref={wrapRef}>
      <div className="date-bar">
        <button
          type="button"
          className="icon-btn"
          aria-label="이전 날짜"
          disabled={loading || !prevDate}
          onClick={() => prevDate && onChange(prevDate)}
        >
          <ChevronLeft size={19} strokeWidth={1.75} />
        </button>

        <button
          ref={triggerRef}
          type="button"
          className="date-trigger num"
          aria-label="날짜 선택 달력 열기"
          aria-expanded={open}
          disabled={!date}
          onClick={() => setOpen((v) => !v)}
        >
          <CalendarDays size={16} strokeWidth={1.75} />
          <span>{formatShortDate(date)}</span>
        </button>

        <button
          type="button"
          className="icon-btn"
          aria-label="다음 날짜"
          disabled={loading || !nextDate}
          onClick={() => nextDate && onChange(nextDate)}
        >
          <ChevronRight size={19} strokeWidth={1.75} />
        </button>
      </div>

      {open && (
        <section className="calendar-popover" role="dialog" aria-label="날짜 선택 달력">
          <div className="calendar-head">
            <button
              type="button"
              className="icon-btn"
              aria-label="이전 달"
              onClick={() => setVisibleMonth((m) => shiftMonth(m, -1))}
            >
              <ChevronLeft size={18} strokeWidth={1.75} />
            </button>
            <strong className="num">{visibleMonth}</strong>
            <button
              type="button"
              className="icon-btn"
              aria-label="다음 달"
              disabled={Boolean(today) && visibleMonth >= monthKey(today)}
              onClick={() => setVisibleMonth((m) => shiftMonth(m, 1))}
            >
              <ChevronRight size={18} strokeWidth={1.75} />
            </button>
          </div>
          <div className="calendar-weekdays" aria-hidden="true">
            {['일', '월', '화', '수', '목', '금', '토'].map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="calendar-grid">
            {monthDates(visibleMonth).map((day, idx) => {
              if (!day) return <span key={`blank-${idx}`} />;
              const selectable = selectableSet.has(day);
              const isSelected = day === date;
              const isToday = day === today;
              return (
                <button
                  key={day}
                  type="button"
                  className={`calendar-day num ${isSelected ? 'selected' : ''} ${isToday ? 'is-today' : ''}`}
                  aria-label={`${formatShortDate(day)}${isToday ? ' 오늘' : ''}`}
                  aria-pressed={isSelected}
                  disabled={!selectable}
                  onClick={() => selectDate(day)}
                >
                  {Number(day.slice(-2))}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
