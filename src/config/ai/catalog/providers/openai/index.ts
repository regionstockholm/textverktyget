import researched from "./inventory.js";
import provider from "./provider.js";
import omni from "./models/gpt-4o.js";
import full from "./models/gpt-4.1.js";
import mini from "./models/gpt-4.1-mini.js";
import reasoning from "./models/gpt-5.4.js";
import astra from "./models/gpt-6.2-astra.js";
import sol from "./models/gpt-6.2-sol.js";
import previousSol from "./models/gpt-6.1-sol.js";
import terra from "./models/gpt-6.1-terra.js";
import { withOpenaiLifecycle } from "./lifecycle.js";

export default { ...provider, models: [astra, sol, previousSol, terra, omni, full, mini, reasoning, ...researched].map(withOpenaiLifecycle) };
