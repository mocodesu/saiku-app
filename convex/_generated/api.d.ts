/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as authInternal from "../authInternal.js";
import type * as comments from "../comments.js";
import type * as communities from "../communities.js";
import type * as communitiesInternal from "../communitiesInternal.js";
import type * as crons from "../crons.js";
import type * as feed from "../feed.js";
import type * as inactivity from "../inactivity.js";
import type * as inactivityDb from "../inactivityDb.js";
import type * as lib_authz from "../lib/authz.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_ids from "../lib/ids.js";
import type * as lib_ledger from "../lib/ledger.js";
import type * as lib_ratelimit from "../lib/ratelimit.js";
import type * as lib_validate from "../lib/validate.js";
import type * as maintenance from "../maintenance.js";
import type * as migrations from "../migrations.js";
import type * as moderation from "../moderation.js";
import type * as moderationInternal from "../moderationInternal.js";
import type * as points from "../points.js";
import type * as posts from "../posts.js";
import type * as security from "../security.js";
import type * as securityInternal from "../securityInternal.js";
import type * as unlocks from "../unlocks.js";
import type * as unlocksApi from "../unlocksApi.js";
import type * as unlocksInternal from "../unlocksInternal.js";
import type * as users from "../users.js";
import type * as votes from "../votes.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  authInternal: typeof authInternal;
  comments: typeof comments;
  communities: typeof communities;
  communitiesInternal: typeof communitiesInternal;
  crons: typeof crons;
  feed: typeof feed;
  inactivity: typeof inactivity;
  inactivityDb: typeof inactivityDb;
  "lib/authz": typeof lib_authz;
  "lib/errors": typeof lib_errors;
  "lib/ids": typeof lib_ids;
  "lib/ledger": typeof lib_ledger;
  "lib/ratelimit": typeof lib_ratelimit;
  "lib/validate": typeof lib_validate;
  maintenance: typeof maintenance;
  migrations: typeof migrations;
  moderation: typeof moderation;
  moderationInternal: typeof moderationInternal;
  points: typeof points;
  posts: typeof posts;
  security: typeof security;
  securityInternal: typeof securityInternal;
  unlocks: typeof unlocks;
  unlocksApi: typeof unlocksApi;
  unlocksInternal: typeof unlocksInternal;
  users: typeof users;
  votes: typeof votes;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
