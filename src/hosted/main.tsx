import "./hosted-i18n";
import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter} from "react-router-dom";
import "../styles/global.css";
import {installSmoothAnchorScroll} from "../shared/smooth-anchor-scroll";
installSmoothAnchorScroll();
import "../styles/theme-mint.css";
import "../styles/theme-turquoise.css";
import "../styles/theme-pink.css";
import "../styles/theme-neon.css";
import "../styles/theme-aurora.css";
import "../styles/theme-mouse.css";
import "../styles/agency-registration.css";
import {ThemeProvider} from "../app/ThemeContext";
import {HostedApp} from "./HostedApp";
import {HostedLoadingProvider} from "./HostedLoading";
import {InstalledAppResume} from "./InstalledAppResume";
import {RoutePageTurn} from "../app/RoutePageTurn";
import "../styles/page-turn.css";
import "../styles/hosted-mobile-forms.css";
// Render immediately: the dictionary chunk loads in parallel with the
// background session check. Screens that need translations suspend on the
// built-in splash copy; the landing page itself never waits for the session.
createRoot(document.getElementById("root")!).render(<StrictMode><ThemeProvider><BrowserRouter><HostedLoadingProvider><InstalledAppResume><HostedApp/></InstalledAppResume><RoutePageTurn hostedAuthPanels/></HostedLoadingProvider></BrowserRouter></ThemeProvider></StrictMode>);
