import researched from "./inventory.js";
import provider from "./provider.js";
import sonnet from "./models/claude-sonnet-4-5.js";
import haiku from "./models/claude-haiku-4-5.js";
import opus from "./models/claude-opus-4-5.js";
import haiku55 from "./models/claude-haiku-5-5.js";
import fable from "./models/claude-fable-5-2.js";

export default { ...provider, models: [haiku55, fable, sonnet, haiku, opus, ...researched] };
