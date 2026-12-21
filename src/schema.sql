CREATE TABLE IF NOT EXISTS restaurants(id text PRIMARY KEY,info jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS dishes(id text PRIMARY KEY,info jsonb NOT NULL, restaurant_id text GENERATED ALWAYS AS (info->>'restaurant_id') STORED REFERENCES restaurants(id));
CREATE TABLE IF NOT EXISTS users(
 id text PRIMARY KEY,email text UNIQUE,secret text,profile jsonb NOT NULL,
 cart jsonb NOT NULL DEFAULT '[]',revision integer NOT NULL DEFAULT 0,
 chat jsonb NOT NULL DEFAULT '{}',memory boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS tokens(digest text PRIMARY KEY,uid text REFERENCES users ON DELETE CASCADE,kind text,expires timestamptz);
CREATE TABLE IF NOT EXISTS previews(id text PRIMARY KEY,uid text REFERENCES users,revision integer,snapshot jsonb,expires timestamptz,stage text);
CREATE TABLE IF NOT EXISTS orders(id text PRIMARY KEY,uid text REFERENCES users,preview text UNIQUE REFERENCES previews,summary jsonb,created timestamptz DEFAULT now(),cancelled timestamptz);
CREATE INDEX IF NOT EXISTS owner_time ON orders(uid,created DESC);
CREATE TABLE IF NOT EXISTS groups(id text PRIMARY KEY,owner_id text REFERENCES users,rid text REFERENCES restaurants,locked boolean DEFAULT false,expires timestamptz DEFAULT now()+interval '6 hours');
CREATE TABLE IF NOT EXISTS members(gid text REFERENCES groups,uid text REFERENCES users,label text,items jsonb DEFAULT '[]',PRIMARY KEY(gid,uid));
