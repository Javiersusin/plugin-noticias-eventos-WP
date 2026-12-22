import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App"
import { SITE_NAME, SITE_SHORT_NAME, SITE_TAGLINE } from "./lib/config"
import "./index.css"

// Título y descripción de la pestaña, según la configuración del municipio.
// (index.html trae los valores por defecto; esto los sobreescribe al cargar.)
document.title = `${SITE_NAME} — Gestor de contenidos`
const metaDescription = document.querySelector('meta[name="description"]')
if (metaDescription) {
  metaDescription.setAttribute("content", `${SITE_TAGLINE} de ${SITE_SHORT_NAME}.`)
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
