import { createHandler } from "../lib/http.js";
import { authRoutes } from "./auth.js";
import { projectRoutes } from "./projects.js";
import { assetRoutes } from "./assets.js";
import { scriptRoutes } from "./scripts.js";
import { walkthroughRoutes } from "./walkthrough.js";
import { draftRoutes } from "./drafts.js";
import { exportRoutes } from "./exports.js";
import { miscRoutes } from "./misc.js";

export const routes = [...authRoutes, ...projectRoutes, ...assetRoutes, ...scriptRoutes, ...walkthroughRoutes, ...draftRoutes, ...exportRoutes, ...miscRoutes];
export const handle = createHandler(routes);
