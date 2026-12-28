// Tables are described here when a module first needs them. SQL migrations are the source of
// truth; an integration test fails if a definition here disagrees with the database.
export * from './discovery.js';
export * from './identity.js';
export * from './moderation.js';
export * from './profile.js';
