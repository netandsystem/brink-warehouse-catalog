import type { ComponentProps } from 'react';
import { DayPicker } from 'react-day-picker';
import { es } from 'react-day-picker/locale';
import { cn } from '@/lib/utils';

export type CalendarProps = ComponentProps<typeof DayPicker>;

export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = 'dropdown',
  locale = es,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      locale={locale}
      showOutsideDays={showOutsideDays}
      captionLayout={captionLayout}
      startMonth={new Date(2015, 0)}
      endMonth={new Date(new Date().getFullYear() + 1, 11)}
      className={cn('ui-calendar', className)}
      classNames={{
        root: 'ui-cal-root',
        months: 'ui-cal-months',
        month: 'ui-cal-month',
        month_caption: 'ui-cal-caption',
        caption_label: 'ui-cal-caption-label',
        dropdowns: 'ui-cal-dropdowns',
        dropdown_root: 'ui-cal-dropdown-root',
        dropdown: 'ui-cal-dropdown',
        nav: 'ui-cal-nav',
        button_previous: 'ui-cal-nav-btn is-prev',
        button_next: 'ui-cal-nav-btn is-next',
        month_grid: 'ui-cal-grid',
        weekdays: 'ui-cal-weekdays',
        weekday: 'ui-cal-weekday',
        week: 'ui-cal-week',
        day: 'ui-cal-day',
        day_button: 'ui-cal-day-btn',
        selected: 'is-selected',
        range_start: 'is-range-start',
        range_middle: 'is-range-middle',
        range_end: 'is-range-end',
        today: 'is-today',
        outside: 'is-outside',
        disabled: 'is-disabled',
        hidden: 'is-hidden',
        ...classNames
      }}
      components={{
        Chevron: ({ orientation }) => {
          if (orientation === 'left') {
            return (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            );
          }
          if (orientation === 'right') {
            return (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
            );
          }
          return (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          );
        }
      }}
      {...props}
    />
  );
}
