import { getDashboard, zagrebToday } from "./lib/api";
import "./styles.css";
import "./nutrition/nutrition.css";

const date = zagrebToday();
const controller = new AbortController();
const response = getDashboard(date, false, controller.signal);
// The request can fail before the UI module finishes loading. Its renderer handles the error.
void response.catch(() => {});
const initial = { date, controller, response };
export type InitialDashboard = typeof initial;
void import("./main").then(({ mountDashboard }) => mountDashboard(initial));
