################################################################################
# Shiny_Pob_26/asistente/agregar_asistente.R
# Inyecta el asistente virtual (entrevistador/a INEGI) en Shiny_Pob_26.html
# y genera Shiny_Pob_26_asistente.html, 100 % autocontenido y offline.
#
# Uso:
#   Rscript agregar_asistente.R            # avatar mujer ("Ana")
#   Rscript agregar_asistente.R hombre     # avatar hombre ("Luis")
#
# O bien, al final de generar_html.R:
#   source(file.path(DIR_SALIDA, "asistente", "agregar_asistente.R"))
################################################################################

local({
  # --- Configuración ----------------------------------------------------------
  args   <- commandArgs(trailingOnly = TRUE)
  genero <- if (length(args) && tolower(args[1]) %in% c("hombre", "m", "h")) "m" else "f"
  if (exists("ASIS_GENERO", inherits = TRUE)) genero <- get("ASIS_GENERO", inherits = TRUE)

  cfg <- if (genero == "m") {
    list(nombre = "Luis", rol = "Entrevistador virtual del INEGI", genero = "m",
         cara = "avatar_hombre_cara.jpg", cuerpo = "avatar_hombre_cuerpo.jpg")
  } else {
    list(nombre = "Ana", rol = "Entrevistadora virtual del INEGI", genero = "f",
         cara = "avatar_mujer_cara.jpg", cuerpo = "avatar_mujer_cuerpo.jpg")
  }

  # --- Rutas ------------------------------------------------------------------
  dir_asis <- local({
    f <- sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE))
    cands <- c(
      if (length(f)) dirname(normalizePath(f[1], winslash = "/", mustWork = FALSE)),
      tryCatch(dirname(normalizePath(sys.frame(1)$ofile, winslash = "/")), error = function(e) NULL),
      if (exists("DIR_SALIDA", inherits = TRUE)) file.path(get("DIR_SALIDA", inherits = TRUE), "asistente"),
      file.path("D:", "Users", "loera", "OneDrive - INEGI", "Proyectos", "Poblacion",
                "Pob_261213", "Shiny_Pob_26", "asistente")
    )
    ok <- cands[file.exists(file.path(cands, "asistente.js"))]
    if (!length(ok)) stop("No se encontró la carpeta 'asistente' con asistente.js")
    ok[1]
  })
  dir_app  <- dirname(dir_asis)
  html_in  <- file.path(dir_app, "Shiny_Pob_26.html")
  html_out <- file.path(dir_app, "Shiny_Pob_26_asistente.html")
  stopifnot(file.exists(html_in))

  leer_txt <- function(f) paste(readLines(f, encoding = "UTF-8", warn = FALSE), collapse = "\n")
  img_b64  <- function(f) paste0("data:image/jpeg;base64,",
                                 gsub("[\r\n]+", "", jsonlite::base64_enc(readBin(f, "raw", file.info(f)$size))))

  # --- 1) Exponer API del tablero (dentro del IIFE, antes del arranque) ------
  ancla <- 'window.addEventListener("DOMContentLoaded", iniciar);'
  api_js <- '
  // ---- API para el asistente virtual (agregado por agregar_asistente.R) ----
  window.PobApp = {
    isReady: () => !!ARR_H_POB,
    get state() { return state; },
    META, ENT_BY_IDX, MUN_BY_CLAVE, MUN_BY_ENT,
    leerRegistro, obtenerSerie, actualizarTodo, syncAnioPiramide,
    syncMunicipioInput: () => syncMunicipioInput(),
    renderQuinqChips: () => renderQuinqChips()
  };
  '

  # --- 2) Bloque del asistente (antes de </body>) -----------------------------
  cfg_js <- sprintf(
    'window.ASIS_CFG = { nombre: %s, rol: %s, genero: %s, avatarCara: "%s", avatarCuerpo: "%s" };',
    jsonlite::toJSON(cfg$nombre, auto_unbox = TRUE),
    jsonlite::toJSON(cfg$rol, auto_unbox = TRUE),
    jsonlite::toJSON(cfg$genero, auto_unbox = TRUE),
    img_b64(file.path(dir_asis, cfg$cara)),
    img_b64(file.path(dir_asis, cfg$cuerpo))
  )
  bloque <- paste0(
    "\n<!-- ===== Asistente virtual INEGI ===== -->\n",
    "<style>\n", leer_txt(file.path(dir_asis, "asistente.css")), "\n</style>\n",
    "<script>", cfg_js, "</script>\n",
    "<script>\n", leer_txt(file.path(dir_asis, "asistente.js")), "\n</script>\n"
  )

  # --- 3) Inserción a nivel de bytes (el HTML pesa ~11 MB) --------------------
  raw  <- readBin(html_in, "raw", file.info(html_in)$size)
  if (length(grepRaw("window.PobApp", raw, fixed = TRUE)))
    stop("El HTML de entrada ya contiene el asistente; regenera Shiny_Pob_26.html primero.")
  p1 <- grepRaw(ancla, raw, fixed = TRUE)
  if (!length(p1)) stop("No se encontró el punto de arranque del tablero en el HTML.")
  p2 <- tail(grepRaw("</body>", raw, fixed = TRUE, all = TRUE), 1)
  if (!length(p2) || p2 < p1) stop("No se encontró </body> en el HTML.")

  a <- function(s) charToRaw(enc2utf8(s))
  out <- c(raw[1:(p1 - 1)], a(api_js), raw[p1:(p2 - 1)], a(bloque), raw[p2:length(raw)])
  writeBin(out, html_out)

  message(sprintf(">>> Asistente '%s' agregado: %s (%.2f MB)",
                  cfg$nombre, html_out, file.info(html_out)$size / 1e6))
})
