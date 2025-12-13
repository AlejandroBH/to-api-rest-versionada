// api-rest-completa-versionada.js
const express = require("express");
const app = express();
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");
const morgan = require("morgan");
const swaggerJsDoc = require("swagger-jsdoc");
const swaggerUi = require("swagger-ui-express");
const axios = require("axios");

app.use(express.json());

const JWT_SECRET = "clave-ultra-secreta";

// Base de datos simulada
let usuarios = [
  {
    id: 1,
    username: "admin",
    password: "password123",
    rol: "admin",
  },
];

// Base de datos simulada
let productos = [
  {
    id: 1,
    nombre: "Laptop",
    precio: 1000,
    categoria: "Electrónica",
    stock: 5,
    activo: true,
  },
  {
    id: 2,
    nombre: "Mouse",
    precio: 25,
    categoria: "Accesorios",
    stock: 10,
    activo: true,
  },
];

// Almacenamiento simulado de webhooks
let webhooks = [];

let siguienteId = 3;
let siguienteWebhookId = 1;

// Función helper para XML
function objectToXML(obj, rootName = "response") {
  function toXML(data, name) {
    if (data === null || data === undefined) return "";

    if (typeof data === "object" && !Array.isArray(data)) {
      const children = Object.entries(data)
        .map(([key, value]) => toXML(value, key))
        .join("");
      return `<${name}>${children}</${name}>`;
    }

    if (Array.isArray(data)) {
      const items = data.map((item, index) => toXML(item, "item")).join("");
      return `<${name}>${items}</${name}>`;
    }

    return `<${name}>${data}</${name}>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n${toXML(obj, rootName)}`;
}

// LOGGING CON MORGAN
morgan.token("user", (req) => (req.user ? req.user.username : "Guest"));

const loggerFormat =
  ":method :url :status :res[content-length] - :response-time ms | User: :user";

app.use(morgan(loggerFormat));

// DOCUMENTACIÓN AUTOMÁTICA CON SWAGGER
const swaggerOptions = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "API REST Versionada",
      version: "2.0.0",
      description: "Documentación automática",
    },
    servers: [{ url: "http://localhost:3000" }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
      },
    },
    paths: {
      "/api/auth/login": {
        post: {
          tags: ["Autenticación"],
          summary: "Login de usuario",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    username: { type: "string" },
                    password: { type: "string" },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: "Token generado con éxito" },
            401: { description: "Credenciales incorrectas" },
          },
        },
      },
      "/api/v2/productos": {
        get: {
          tags: ["Productos V2"],
          summary: "Listar productos",
          responses: {
            200: { description: "Lista de productos" },
          },
        },
      },
    },
  },
  apis: [],
};

const swaggerDocs = swaggerJsDoc(swaggerOptions);
app.use("/documentacion", swaggerUi.serve, swaggerUi.setup(swaggerDocs));

// CONFIGURACIÓN DE RATE LIMIT

// Limitador general para toda la API
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Demasiadas peticiones",
    message:
      "Has excedido el límite de 5 peticiones en 15 minutos. Intenta más tarde.",
  },
  // Adaptamos la respuesta al formato solicitado (JSON, XML, etc.) usando tu función
  handler: (req, res, next, options) => {
    sendResponse(res, options.message, 429, req.requestedFormat);
  },
});

// SISTEMA WEBHOOK
async function dispararWebhooks(evento, data) {
  const suscripciones = webhooks.filter(
    (w) => w.evento === evento || w.evento === "*"
  );

  console.log(
    `[Webhook] Disparando evento "${evento}" para ${suscripciones.length} suscriptores.`
  );

  suscripciones.forEach(async (webhook) => {
    try {
      await axios.post(
        webhook.url,
        {
          evento,
          timestamp: new Date().toISOString(),
          data,
        },
        { timeout: 5000 }
      );
      console.log(`[Webhook] Notificación enviada con éxito a: ${webhook.url}`);
    } catch (error) {
      console.error(
        `[Webhook] Error enviando a ${webhook.url}: ${error.message}`
      );
    }
  });
}

// MIDDLEWARES DE AUTENTICACIÓN

// Generar Token
function generarToken(usuario) {
  return jwt.sign(
    { id: usuario.id, username: usuario.username, rol: usuario.rol },
    JWT_SECRET,
    { expiresIn: "1h" }
  );
}

// Middleware para proteger rutas
const verificarToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return sendResponse(
      res,
      { error: "Acceso denegado. Token no proporcionado" },
      401,
      req.requestedFormat
    );
  }

  try {
    const verificado = jwt.verify(token, JWT_SECRET);
    req.user = verificado;
    next();
  } catch (error) {
    sendResponse(
      res,
      { error: "Token inválido o expirado" },
      403,
      req.requestedFormat
    );
  }
};

// Middleware de content negotiation
app.use((req, res, next) => {
  const accept = req.headers.accept || "";
  const format = req.query.format;

  if (
    format === "xml" ||
    accept.includes("application/xml") ||
    accept.includes("text/xml")
  ) {
    req.requestedFormat = "xml";
  } else if (format === "html" || accept.includes("text/html")) {
    req.requestedFormat = "html";
  } else {
    req.requestedFormat = "json";
  }

  next();
});

// Función helper para respuestas
function sendResponse(res, data, statusCode = 200, format = "json") {
  res.status(statusCode);

  switch (format) {
    case "xml":
      res.set("Content-Type", "application/xml");
      return res.send(objectToXML(data));

    case "html":
      res.set("Content-Type", "text/html");
      if (typeof data === "string") {
        return res.send(data);
      }
      return res.send(`<pre>${JSON.stringify(data, null, 2)}</pre>`);

    default:
      return res.json(data);
  }
}

// Router de autenticación
/**
 * @openapi
 * /api/auth/login:
 * post:
 * tags:
 * - Autenticación
 * summary: Iniciar sesión para obtener un token JWT
 * requestBody:
 * required: true
 * content:
 * application/json:
 * schema:
 * type: object
 * properties:
 * username:
 * type: string
 * password:
 * type: string
 * responses:
 * 200:
 * description: Login exitoso
 * 401:
 * description: Contraseña incorrecta
 * 404:
 * description: Usuario no encontrado
 */
app.post("/api/auth/login", async (req, res) => {
  const { username, password } = req.body;

  const usuario = usuarios.find((u) => u.username === username);
  if (!usuario) {
    return sendResponse(
      res,
      { error: "Usuario no encontrado" },
      404,
      req.requestedFormat
    );
  }

  if (usuario.password !== password) {
    return sendResponse(
      res,
      { error: "Contraseña incorrecta" },
      401,
      req.requestedFormat
    );
  }

  const token = generarToken(usuario);
  sendResponse(
    res,
    {
      mensaje: "Login exitoso",
      token,
      user: { username: usuario.username, rol: usuario.rol },
    },
    200,
    req.requestedFormat
  );
});

// Crear routers versionados
function createVersionedRouter(version) {
  const router = express.Router();

  router.use((req, res, next) => {
    req.apiVersion = version;
    res.set("API-Version", version);
    next();
  });

  return router;
}

app.use("/api/", apiLimiter);

const webhookRouter = express.Router();
const v1Router = createVersionedRouter("v1");
const v2Router = createVersionedRouter("v2");

// Listar mis webhooks
webhookRouter.get("/", (req, res) => {
  sendResponse(res, webhooks, 200, req.requestedFormat);
});

// Suscribirse a un evento
webhookRouter.post("/", (req, res) => {
  const { url, evento } = req.body;

  if (!url || !evento) {
    return sendResponse(
      res,
      { error: "URL y evento son requeridos" },
      400,
      req.requestedFormat
    );
  }

  const nuevoWebhook = {
    id: siguienteWebhookId++,
    url,
    evento,
  };

  webhooks.push(nuevoWebhook);
  sendResponse(
    res,
    { mensaje: "Suscripción exitosa", webhook: nuevoWebhook },
    201,
    req.requestedFormat
  );
});

// Eliminar suscripción
webhookRouter.delete("/:id", (req, res) => {
  const id = parseInt(req.params.id);
  webhooks = webhooks.filter((w) => w.id !== id);
  sendResponse(
    res,
    { mensaje: "Suscripción eliminada" },
    200,
    req.requestedFormat
  );
});

// API V1 - Básica
v1Router.get("/productos", (req, res) => {
  const { categoria } = req.query;
  let resultados = productos;

  if (categoria) {
    resultados = resultados.filter((p) => p.categoria === categoria);
  }

  sendResponse(
    res,
    {
      productos: resultados.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        precio: p.precio,
      })),
    },
    200,
    req.requestedFormat
  );
});

v1Router.get("/productos/:id", (req, res) => {
  const id = parseInt(req.params.id);
  const producto = productos.find((p) => p.id === id);

  if (!producto) {
    return sendResponse(
      res,
      { error: "Producto no encontrado" },
      404,
      req.requestedFormat
    );
  }

  sendResponse(
    res,
    {
      id: producto.id,
      nombre: producto.nombre,
      precio: producto.precio,
    },
    200,
    req.requestedFormat
  );
});

v1Router.post("/productos", (req, res) => {
  const { nombre, precio } = req.body;

  if (!nombre || !precio) {
    return sendResponse(
      res,
      { error: "Nombre y precio requeridos" },
      400,
      req.requestedFormat
    );
  }

  const nuevoProducto = {
    id: siguienteId++,
    nombre,
    precio: parseFloat(precio),
    categoria: "General",
    stock: 0,
    activo: true,
  };

  productos.push(nuevoProducto);
  sendResponse(
    res,
    { mensaje: "Producto creado", producto: nuevoProducto },
    201,
    req.requestedFormat
  );
});

// API V2 - Avanzada
/**
 * @openapi
 * /api/v2/productos:
 * get:
 * tags:
 * - Productos V2
 * summary: Obtener lista de productos con filtros
 * parameters:
 * - in: query
 * name: categoria
 * schema:
 * type: string
 * - in: query
 * name: precio_min
 * schema:
 * type: number
 * responses:
 * 200:
 * description: Operación exitosa
 * content:
 * application/json:
 * schema:
 * type: object
 * properties:
 * success:
 * type: boolean
 * data:
 * type: array
 * items:
 * type: object
 */
v2Router.get("/productos", (req, res) => {
  const {
    categoria,
    precio_min,
    precio_max,
    activo,
    pagina = 1,
    limite = 10,
    ordenar,
  } = req.query;

  let resultados = [...productos];

  // Filtros
  if (categoria) {
    resultados = resultados.filter((p) => p.categoria === categoria);
  }

  if (precio_min) {
    resultados = resultados.filter((p) => p.precio >= parseFloat(precio_min));
  }

  if (precio_max) {
    resultados = resultados.filter((p) => p.precio <= parseFloat(precio_max));
  }

  if (activo !== undefined) {
    resultados = resultados.filter((p) => p.activo === (activo === "true"));
  }

  // Ordenamiento
  if (ordenar) {
    switch (ordenar) {
      case "precio_asc":
        resultados.sort((a, b) => a.precio - b.precio);
        break;
      case "precio_desc":
        resultados.sort((a, b) => b.precio - a.precio);
        break;
      case "nombre":
        resultados.sort((a, b) => a.nombre.localeCompare(b.nombre));
        break;
    }
  }

  // Paginación
  const paginaNum = parseInt(pagina);
  const limiteNum = parseInt(limite);
  const inicio = (paginaNum - 1) * limiteNum;
  const paginados = resultados.slice(inicio, inicio + limiteNum);

  const respuesta = {
    success: true,
    data: paginados,
    meta: {
      total: resultados.length,
      pagina: paginaNum,
      limite: limiteNum,
      paginasTotal: Math.ceil(resultados.length / limiteNum),
    },
    filtros: req.query,
  };

  sendResponse(res, respuesta, 200, req.requestedFormat);
});

v2Router.get("/productos/:id", (req, res) => {
  const id = parseInt(req.params.id);
  const producto = productos.find((p) => p.id === id);

  if (!producto) {
    return sendResponse(
      res,
      { error: "Producto no encontrado" },
      404,
      req.requestedFormat
    );
  }

  sendResponse(
    res,
    {
      success: true,
      data: producto,
    },
    200,
    req.requestedFormat
  );
});

v2Router.post("/productos", verificarToken, (req, res) => {
  const { nombre, precio, categoria, stock } = req.body;

  if (!nombre || !precio) {
    return sendResponse(
      res,
      {
        error: "Nombre y precio son requeridos",
        camposRequeridos: ["nombre", "precio"],
      },
      400,
      req.requestedFormat
    );
  }

  if (precio <= 0) {
    return sendResponse(
      res,
      { error: "El precio debe ser mayor a 0" },
      400,
      req.requestedFormat
    );
  }

  const nuevoProducto = {
    id: siguienteId++,
    nombre: nombre.trim(),
    precio: parseFloat(precio),
    categoria: categoria || "General",
    stock: parseInt(stock) || 0,
    activo: true,
    fechaCreacion: new Date().toISOString(),
  };

  productos.push(nuevoProducto);
  dispararWebhooks("producto.creado", nuevoProducto); // dispara webhook

  sendResponse(
    res,
    {
      success: true,
      message: "Producto creado exitosamente",
      data: nuevoProducto,
    },
    201,
    req.requestedFormat
  );
});

v2Router.put("/productos/:id", verificarToken, (req, res) => {
  const id = parseInt(req.params.id);
  const indice = productos.findIndex((p) => p.id === id);

  if (indice === -1) {
    return sendResponse(
      res,
      { error: "Producto no encontrado" },
      404,
      req.requestedFormat
    );
  }

  const { nombre, precio, categoria, stock, activo } = req.body;

  if (!nombre || !precio) {
    return sendResponse(
      res,
      { error: "Nombre y precio son requeridos" },
      400,
      req.requestedFormat
    );
  }

  productos[indice] = {
    id,
    nombre: nombre.trim(),
    precio: parseFloat(precio),
    categoria: categoria || productos[indice].categoria,
    stock: parseInt(stock) || productos[indice].stock,
    activo: activo !== undefined ? activo : productos[indice].activo,
    fechaCreacion: productos[indice].fechaCreacion,
    fechaActualizacion: new Date().toISOString(),
  };

  sendResponse(
    res,
    {
      success: true,
      message: "Producto actualizado",
      data: productos[indice],
    },
    200,
    req.requestedFormat
  );
});

v2Router.delete("/productos/:id", verificarToken, (req, res) => {
  const id = parseInt(req.params.id);
  const indice = productos.findIndex((p) => p.id === id);

  if (indice === -1) {
    return sendResponse(
      res,
      { error: "Producto no encontrado" },
      404,
      req.requestedFormat
    );
  }

  const productoEliminado = productos.splice(indice, 1)[0];
  dispararWebhooks("producto.eliminado", productoEliminado); // dispara webhook

  sendResponse(
    res,
    {
      success: true,
      message: "Producto eliminado",
      data: productoEliminado,
    },
    200,
    req.requestedFormat
  );
});

// Montar versiones
app.use("/api/v1", v1Router);
app.use("/api/v2", v2Router);

// Versión por defecto (v2)
app.use("/api/v2/webhooks", verificarToken, webhookRouter);
app.use("/api", v2Router);

// Información de versiones
app.get("/api/versions", (req, res) => {
  sendResponse(
    res,
    {
      versions: {
        v1: {
          status: "deprecated",
          description: "Versión básica, limitada funcionalidad",
          deprecatedAt: "2024-01-01",
        },
        v2: {
          status: "current",
          description: "Versión completa con todas las funcionalidades",
          releasedAt: "2024-06-01",
        },
      },
      current: "v2",
      supportedFormats: ["json", "xml", "html"],
      documentation: {
        v1: "/api/v1",
        v2: "/api/v2",
      },
    },
    200,
    req.requestedFormat
  );
});

// Página de inicio
app.get("/", (req, res) => {
  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>API REST Versionada</title>
      <style>
        body { font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
        .version { background: #f0f0f0; padding: 10px; margin: 10px 0; border-radius: 5px; }
        .current { border-left: 4px solid #28a745; }
        .deprecated { border-left: 4px solid #ffc107; }
        code { background: #e8e8e8; padding: 2px 4px; border-radius: 3px; }
      </style>
    </head>
    <body>
      <h1>🚀 API REST Completa con Versionado</h1>
      <p>API que soporta múltiples versiones y formatos de respuesta.</p>

      <h2>Versiones Disponibles</h2>
      <div class="version current">
        <h3>API v2 (Actual)</h3>
        <p>Versión completa con todas las funcionalidades avanzadas.</p>
        <ul>
          <li>Filtros avanzados y paginación</li>
          <li>Ordenamiento de resultados</li>
          <li>Validaciones robustas</li>
          <li>Respuestas en JSON, XML y HTML</li>
        </ul>
        <p><strong>Endpoint:</strong> <code>/api/v2/productos</code></p>
      </div>

      <div class="version deprecated">
        <h3>API v1 (Obsoleta)</h3>
        <p>Versión básica mantenida por compatibilidad.</p>
        <p><strong>Endpoint:</strong> <code>/api/v1/productos</code></p>
      </div>

      <h2>Formatos Soportados</h2>
      <ul>
        <li><strong>JSON (por defecto):</strong> <code>Accept: application/json</code></li>
        <li><strong>XML:</strong> <code>Accept: application/xml</code> o <code>?format=xml</code></li>
        <li><strong>HTML:</strong> <code>Accept: text/html</code> o <code>?format=html</code></li>
      </ul>

      <h2>Ejemplos de Uso</h2>
      <h3>Listar productos (JSON):</h3>
      <code>GET /api/productos</code>

      <h3>Listar productos (XML):</h3>
      <code>GET /api/productos?format=xml</code>

      <h3>Filtrar productos:</h3>
      <code>GET /api/productos?categoria=Electrónica&precio_min=100</code>

      <h3>Crear producto (requiere autenticación):</h3>
      <code>POST /api/productos</code> con body JSON
    </body>
    </html>
  `;

  res.send(html);
});

// Manejo de errores
app.use((error, req, res, next) => {
  console.error("Error:", error);
  sendResponse(
    res,
    {
      error: "Error interno del servidor",
      message:
        process.env.NODE_ENV === "development" ? error.message : undefined,
    },
    500,
    req.requestedFormat
  );
});

// 404
app.use((req, res) => {
  sendResponse(
    res,
    {
      error: "Ruta no encontrada",
      metodo: req.method,
      ruta: req.url,
    },
    404,
    req.requestedFormat
  );
});

// Iniciar servidor
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(
    `🚀 API REST Versionada ejecutándose en http://localhost:${PORT}`
  );
  console.log(`📖 Documentación en http://localhost:${PORT}`);
  console.log(`🔄 Versiones: v1 (deprecated) y v2 (current)`);
  console.log(
    `📋 Format: JSON (default), XML (?format=xml), HTML (?format=html)`
  );
});

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\n👋 Cerrando servidor...");
  process.exit(0);
});
