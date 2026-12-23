'use client';

import type { Peer } from '@/lib/types';

import { Avatar } from '../Avatar';

function describe(people: Peer[]): string {
  const typing = people.filter((person) => person.typing).map((person) => person.name.split(' ')[0]);
  if (typing.length === 1) return `${typing[0]} is editing`;
  if (typing.length > 1) return `${typing.slice(0, -1).join(', ')} and ${typing[typing.length - 1]} are editing`;
  if (people.length === 1) return `${people[0].name.split(' ')[0]} is here`;
  return `${people.length} others are here`;
}

/** Everyone else with this document open. Clicking a person jumps to their cursor. */
export function PeoplePresent({ peers, currentUserId }: { peers: Peer[]; currentUserId: string }) {
  const people = new Map<string, Peer>();
  peers.forEach((peer) => {
    if (peer.userId === currentUserId) return;
    const known = people.get(peer.userId);
    if (!known || (peer.typing && !known.typing)) people.set(peer.userId, peer);
  });
  const list = [...people.values()];

  return (
    <div className="present" aria-live="polite" data-testid="people-present">
      {list.length > 0 ? (
        <>
          <span className="present-label">{describe(list)}</span>
          <span className="present-people">
            {list.map((person) => (
              <button
                key={person.userId}
                type="button"
                className={`present-person ${person.typing ? 'present-person--typing' : ''}`}
                style={{ '--person': person.color } as React.CSSProperties}
                title={`Go to ${person.name}'s cursor`}
                aria-label={`Go to ${person.name}'s cursor`}
                onClick={() =>
                  document
                    .querySelector(`[data-cursor-user="${person.userId}"]`)
                    ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
                }
              >
                <Avatar name={person.name} color={person.color} size="sm" />
              </button>
            ))}
          </span>
        </>
      ) : null}
    </div>
  );
}
