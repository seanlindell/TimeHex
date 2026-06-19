import { DateTime } from 'luxon';

export default function getDaysAcrossTimezones(startEpoch: number, endEpoch: number) {
  // Convert epochs to DateTime objects in UTC
  const startUTC = DateTime.fromSeconds(startEpoch, { zone: 'utc' });
  const endUTC = DateTime.fromSeconds(endEpoch, { zone: 'utc' });
  
  // The earliest possible timezone is UTC-12 (e.g., Baker Island)
  // The latest possible timezone is UTC+14 (e.g., Kiribati)
  // So we need to check from UTC-12 to UTC+14
  
  // Get the earliest possible day (in UTC-12)
  const earliestDay = startUTC.setZone('UTC-12').startOf('day').setZone('utc');
  
  // Get the latest possible day (in UTC+14)
  const latestDay = endUTC.setZone('UTC+14').endOf('day').setZone('utc');
  
  // Generate array of all days between earliest and latest
  const days = [];
  let currentDay = earliestDay.startOf('day');
  const lastDay = latestDay.startOf('day');
  
  while (currentDay <= lastDay) {
    days.push(currentDay);
    currentDay = currentDay.plus({ days: 1 });
  }
  
  return days;
}