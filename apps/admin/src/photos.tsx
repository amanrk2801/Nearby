import { type PhotoQueue, photoQueueSchema } from '@nearby/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { get, post } from './api';
import { Loaded, Photo } from './parts';
import { when } from './words';

export function Photos() {
  const query = useQuery({
    queryKey: ['photos'],
    queryFn: () => get('photos', photoQueueSchema),
    refetchInterval: 60_000,
  });
  return (
    <>
      <h1>Photos</h1>
      <p>
        Approve a photo when it shows one adult whose face can be seen, with no nudity, weapon,
        phone number or other contact. If someone looks under 18, reject it and open the account.
      </p>
      <Loaded query={query}>
        {({ items, waiting }) =>
          items.length === 0 ? (
            <p>Nothing is waiting.</p>
          ) : (
            <>
              <p>{waiting} waiting, oldest first.</p>
              <ul className="grid">
                {items.map((photo) => (
                  <Item key={photo.id} photo={photo} />
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
    </>
  );
}

function Item({ photo }: { photo: PhotoQueue['items'][number] }) {
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'reject') =>
      post(`photos/${photo.id}/decision`, { decision }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['photos'] }),
  });
  const name = photo.displayName ?? 'No name yet';
  return (
    <li className="card">
      <Photo url={photo.url} label={`photo of ${name}`} />
      <p>
        <a href={`#/accounts/${photo.userId}`}>
          {name}
          {photo.age !== null && `, ${photo.age}`}
        </a>
        <br />
        <small>{when(photo.sentAt)}</small>
      </p>
      {photo.alsoUsedBy.length > 0 && (
        <p className="late">
          Looks the same as a photo of{' '}
          {photo.alsoUsedBy.map((id, i) => (
            <span key={id}>
              {i > 0 && ', '}
              <a href={`#/accounts/${id}`}>another account</a>
            </span>
          ))}
        </p>
      )}
      {decide.error && (
        <p role="alert" className="problem">
          {decide.error.message}
        </p>
      )}
      <div className="buttons">
        {(['approve', 'reject'] as const).map((decision) => (
          <button
            key={decision}
            type="button"
            className={decision === 'approve' ? 'main' : undefined}
            aria-label={`${decision === 'approve' ? 'Approve' : 'Reject'} the photo of ${name}`}
            disabled={decide.isPending}
            onClick={() => {
              decide.mutate(decision);
            }}
          >
            {decision === 'approve' ? 'Approve' : 'Reject'}
          </button>
        ))}
      </div>
    </li>
  );
}
