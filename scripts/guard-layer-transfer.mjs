import {rejectLegacyImerg} from "../server/imerg-restriction.mjs";

// Keep this the first dependency of every legacy transfer entry point.
rejectLegacyImerg();
