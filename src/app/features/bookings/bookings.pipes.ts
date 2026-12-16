import { Pipe, PipeTransform } from '@angular/core';
import { BookingDuration, formatBookingDuration, formatBookingTime } from './bookings.models';

/** `{{ b.duration | bookingDuration }}` — "ساعة واحدة و30 دقيقة" · "45 دقيقة + مدة مفتوحة". */
@Pipe({ name: 'bookingDuration', standalone: true })
export class BookingDurationPipe implements PipeTransform {
  transform(value: BookingDuration | null | undefined): string {
    return value ? formatBookingDuration(value) : '—';
  }
}

/** `{{ b.date | bookingTime: b.timeZone }}` — "9:30 م" in the booking country's zone. */
@Pipe({ name: 'bookingTime', standalone: true })
export class BookingTimePipe implements PipeTransform {
  transform(value: string | null | undefined, timeZone: string | null = null): string {
    return formatBookingTime(value ?? null, timeZone);
  }
}

export const BOOKING_PIPES = [BookingDurationPipe, BookingTimePipe] as const;
