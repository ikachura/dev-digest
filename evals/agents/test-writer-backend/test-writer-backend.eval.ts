import { describeAgent, runAgentCases } from "../../src/index.js";
import { cases } from "./test-writer-backend.cases.js";

describeAgent("test-writer-backend", () => runAgentCases("test-writer-backend", cases));
