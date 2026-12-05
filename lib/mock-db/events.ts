import { readData, updateData } from './index';
import { Event, EventStatus } from '@/types';
import { generateId, now } from '@/lib/utils';

const FILE = 'events';

export async function getAllEvents(): Promise<Event[]> {
  return readData<Event>(FILE);
}

export async function getEventById(id: string): Promise<Event | undefined> {
  const events = await readData<Event>(FILE);

  return events.find(e => e.id === id);
}

export async function createEvent(
  data: Omit<Event, 'id' | 'created_at' | 'updated_at' | 'status'>
): Promise<Event> {
  return updateData<Event, Event>(FILE, (events) => {
    const publishToWebsite = data.publish_to_website ?? true;
    const newEvent: Event = {
      ...data,
      id: generateId(),
      publish_to_website: publishToWebsite,
      status: publishToWebsite ? 'upcoming' : 'draft',
      created_at: now(),
      updated_at: now(),
    };

    events.push(newEvent);

    return { data: events, result: newEvent };
  });
}

export async function updateEvent(
  id: string,
  updates: Partial<Omit<Event, 'id' | 'created_at'>>,
  expectedUpdatedAt?: string,
): Promise<Event | undefined> {
  return updateData<Event, Event | undefined>(FILE, (events) => {
    const index = events.findIndex(e => e.id === id);

    if (index === -1) {
      throw new Error(`Event ${id} not found`);
    }
    if (expectedUpdatedAt !== undefined && events[index].updated_at !== expectedUpdatedAt) {
      return { data: events, result: undefined, skipWrite: true };
    }

    const previousTime = Date.parse(events[index].updated_at);
    const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime + 1 : 0)).toISOString();

    events[index] = { ...events[index], ...updates, updated_at: updatedAt };

    return { data: events, result: events[index] };
  });
}

export async function deleteEvent(id: string): Promise<void> {
  await updateData<Event, void>(FILE, (events) => ({
    data: events.filter(e => e.id !== id),
    result: undefined,
  }));
}
