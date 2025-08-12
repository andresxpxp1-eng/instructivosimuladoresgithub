const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const path = require('path');
const { sql, config } = require('./db');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const router = express.Router();
const app = express();
const PORT = 3000;

const livereload = require('livereload');
const connectLivereload = require('connect-livereload');
const fs = require('fs'); //ruta para los instructivos


//uso de archivos estaticos

app.use(express.static('public'));
app.use(express.static(path.join(__dirname, 'public')));




// Configurar EJS como motor de vistas
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));



// Middleware para evitar caché del navegador
app.use((req, res, next) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
});

app.use(express.static(path.join(__dirname, 'public')));
app.use(bodyParser.urlencoded({ extended: false }));
app.use(session({
    secret: 'secreto123',
    resave: false,
    saveUninitialized: true
}));



// Página principal
// Página principal (login)
app.get('/', (req, res) => {
    if (req.session.autenticado) {
        if (req.session.rol === 'admin') {
            return res.redirect('/admin');
        } else {
            return res.redirect('/usuario');
        }
    } else {
        const mensaje = req.session.mensaje;
        req.session.mensaje = null; // Limpiar para no volver a mostrarlo
        res.render('login', { mensaje });
    }
});

/**rutas para la pagina  **/
// Ruta para mostrar los instructivos//
app.get('/instructivos/:tema', (req, res) => {
  const tema = req.params.tema.toLowerCase();

  const temasValidos = ['montajeplatos', 'salsas', 'cocina', 'jugos', 'moros', 'parrilla'];

  if (!temasValidos.includes(tema)) {
    return res.status(404).send('Tema no encontrado');
  }

  // Aquí puedes pasar más datos si quieres, por ahora solo el usuario
  res.render(`instructivos/${tema}`, { usuario: req.session.usuario });
});

app.get('/instructivos', (req, res) => {
  if (!req.session.autenticado || req.session.rol !== 'usuario') {
    return res.status(403).send('No autorizado');
  }
  res.render('instructivos', { usuario: req.session.usuario });
});



// Ruta GET para mostrar el formulario de recuperar contraseña (etapa 1)
app.get('/recuperar', (req, res) => {
  res.render('recuperar', {
    etapa: 1,
    mensaje: null,
    preguntas: null,
    tempPassword: null,
    usuario: null
  });
});

/*pestaña nuevos ingresos*/
app.get('/nuevosingresos', (req, res) => {
  if (!req.session.autenticado || req.session.rol !== 'usuario') {
    return res.status(403).send('No autorizado');
  }
  res.render('nuevosingresos'); // renderiza solo el partial
});

/*pestaña nuestro equipo*/
app.get('/equipo', (req, res) => {
  if (!req.session.autenticado || req.session.rol !== 'usuario') {
    return res.status(403).send('No autorizado');
  }
  res.render('equipo'); // renderiza solo el partial
});

/*simuladores*/
app.get('/simuladores', (req, res) => {
  if (!req.session.autenticado || req.session.rol !== 'usuario') {
    return res.status(403).send('No autorizado');
  }
  res.render('simuladores');
});

// Ruta de login
app.post('/login', async (req, res) => {
  const { usuario, clave } = req.body;

  try {
    const pool = await sql.connect(config);
    const result = await pool.request()
      .input('usuario', sql.VarChar, usuario)
      .query('SELECT * FROM usuarios WHERE username COLLATE Latin1_General_CS_AS = @usuario');

    if (result.recordset.length > 0) {
      const usuarioDB = result.recordset[0];
      const match = await bcrypt.compare(clave, usuarioDB.password);

      if (match) {
        req.session.autenticado = true;
        req.session.usuario = usuarioDB.username;
        req.session.rol = usuarioDB.rol;
        req.session.userId = usuarioDB.id;  // <--- aquí

        if (usuarioDB.rol === 'admin') {
          return res.redirect('/admin');
        } else {
          return res.redirect('/usuario');
        }
      } else {
        return res.render('login', { mensaje: ' Usuario o clave incorrecta' });
      }
    } else {
      return res.render('login', { mensaje: ' Usuario no encontrado' });
    }
  } catch (err) {
    console.error('Error en login:', err);
    return res.send('❌ Error al conectar a la base de datos.');
  }
});



// Ruta protegida para usuario
app.get('/usuario', (req, res) => {
    if (!req.session.autenticado || req.session.rol !== 'usuario') {
        return res.redirect('/');
    }
    res.render('usuario', { usuario: req.session.usuario });
});

// Ruta protegida para admin
app.get('/admin', (req, res) => {
    if (!req.session.autenticado || req.session.rol !== 'admin') {
        return res.redirect('/');
    }
    res.render('admin',{ usuario: req.session.usuario });
});

/*ruta para el ingreso de las evaluaciones*/
/*platos evaluacion*/
// mostrar la evaluacion salsas
app.get('/evaluacion/:tema', async (req, res) => {
  const tema = req.params.tema;
  

  // Si ya terminó la evaluación, redirige al menú
  if (req.session.evaluacionTerminada) {
    req.session.evaluacionTerminada = false; // limpiamos la marca para permitir otra evaluación en el futuro
    return res.redirect('/usuario');
  }

  try {
    const pool = await sql.connect(config);
    const resultado = await pool.request()
      .input('tema', sql.VarChar, tema)
      .query('SELECT TOP 10 * FROM preguntas WHERE tema = @tema ORDER BY NEWID()'); // aleatorio

    res.render('evaluacion', { tema, preguntas: resultado.recordset });
  } catch (error) {
    console.error(error);
    res.send('Error al cargar la evaluación');
  }
});

// ruta para calificar la evaluacion
app.post('/evaluacion/:tema/enviar', async (req, res) => {
  const tema = req.params.tema;
  const respuestas = req.body;

  const id_usuario = req.session.userId || null;

  if (!id_usuario) {
    return res.status(401).send('❌ No estás autenticado. Por favor inicia sesión.');
  }

  const fecha = new Date();

  try {
    const pool = await sql.connect(config);

    // Obtener las preguntas para el tema
    const preguntasResult = await pool.request()
      .input('tema', sql.VarChar, tema)
      .query('SELECT * FROM preguntas WHERE tema = @tema');
    
    const preguntas = preguntasResult.recordset;

    let correctas = 0;

    // Contar respuestas correctas
    preguntas.forEach(p => {
      const userAnswer = respuestas[`respuesta_${p.id}`];
      if (userAnswer && userAnswer.trim().toUpperCase() === p.respuesta_correcta.trim().toUpperCase()) {
        correctas++;
      }
    });

    const total = preguntas.length;
    const puntaje = Math.round((correctas / total) * 10);

    // Insertar resultado y obtener id insertado
    const insertResult = await pool.request()
      .input('id_usuario', sql.Int, id_usuario)
      .input('tema', sql.VarChar, tema)
      .input('puntaje', sql.Int, puntaje)
      .input('fecha', sql.DateTime, fecha)
      .query(`
        INSERT INTO resultados (id_usuario, tema, puntaje, fecha)
        OUTPUT INSERTED.id
        VALUES (@id_usuario, @tema, @puntaje, @fecha)
      `);

    const idResultado = insertResult.recordset[0].id;

    // Guardar detalle de respuestas
for (const p of preguntas) {
  const userAnswer = respuestas[`respuesta_${p.id}`];
  if (userAnswer) { // Sólo guarda si respondió
    const esCorrecta = userAnswer.trim().toUpperCase() === p.respuesta_correcta.trim().toUpperCase() ? 1 : 0;

    await pool.request()
      .input('id_resultado', sql.Int, idResultado)
      .input('id_pregunta', sql.Int, p.id)
      .input('respuesta_usuario', sql.NVarChar, userAnswer)
      .input('es_correcta', sql.Bit, esCorrecta)
      .query(`
        INSERT INTO detalle_resultados (id_resultado, id_pregunta, respuesta_usuario, es_correcta)
        VALUES (@id_resultado, @id_pregunta, @respuesta_usuario, @es_correcta)
      `);
  }
}

    // Mensaje de retroalimentación
    const mensajeRetroalimentacion = puntaje < 8 
      ? '🔁 Revisa los instructivos y vuelve a intentarlo, tú puedes. 🙌.' 
      : '✅ ¡Buen trabajo! Has comprendido bien el tema.';

    // Marcar que la evaluación terminó para controlar acceso
    req.session.evaluacionTerminada = true;

    // Renderizar la vista con nota y mensaje
    res.render('evaluacion', {
      tema,
      preguntas,
      puntaje,
      mensajeRetroalimentacion
    });

  } catch (error) {
    console.error('Error al calificar o guardar el resultado:', error);
    res.status(500).send('Error en el servidor al guardar resultado.');
  }
});
// En tu ruta /admin/preguntasEvaluacion/:idResultado
app.get('/admin/preguntasEvaluacion/:idResultado', async (req, res) => {
  const idResultado = req.params.idResultado;
  try {
    await sql.connect(config);
    const result = await sql.query`
  SELECT 
    p.id,
    p.pregunta,
    p.opcion1,
    p.opcion2,
    p.opcion3,
    p.opcion4,
    p.respuesta_correcta,
    d.respuesta_usuario,
    d.es_correcta
  FROM detalle_resultados d
  INNER JOIN preguntas p ON d.id_pregunta = p.id
  WHERE d.id_resultado = ${idResultado}
    AND d.respuesta_usuario IS NOT NULL
    AND d.respuesta_usuario <> ''
  ORDER BY d.id_detalle
`;

    res.json(result.recordset);
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al obtener preguntas');
  }
});



// Cierre de sesión
app.get('/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) {
            console.error('Error al cerrar sesión:', err);
            res.send('❌ Error al cerrar sesión');
        } else {
            res.redirect('/');
        }
    });
});

// Recuperar contraseña
app.post('/recuperar', async (req, res) => {
    const { usuario, respuesta1, respuesta2 } = req.body;

    try {
        const pool = await sql.connect(config);

        // Buscar usuario
        const userResult = await pool.request()
            .input('usuario', sql.VarChar, usuario)
            .query('SELECT * FROM usuarios WHERE username COLLATE Latin1_General_CS_AS = @usuario');

        if (userResult.recordset.length === 0) {
            return res.render('recuperar', {
                etapa: 1,
                mensaje: '❌ Usuario no encontrado.',
                preguntas: null,
                tempPassword: null
            });
        }

        const usuarioDB = userResult.recordset[0];
        if (usuarioDB.rol === 'admin') {
  return res.render('recuperar', {
    etapa: 1,
    mensaje: '⚠️ No está permitido recuperar la contraseña del administrador desde este formulario.',
    preguntas: null,
    tempPassword: null
  });
}
        // Obtener preguntas de seguridad del usuario
        const preguntasResult = await pool.request()
            .input('id_usuario', sql.Int, usuarioDB.id)
            .query('SELECT pregunta, respuesta FROM preguntas_seguridad WHERE id_usuario = @id_usuario');

        // Validar que existan al menos 2 preguntas
        if (!preguntasResult.recordset || preguntasResult.recordset.length < 2) {
            return res.render('recuperar', {
                etapa: 1,
                mensaje: '⚠️ El usuario no tiene preguntas de seguridad configuradas.',
                preguntas: null,
                tempPassword: null
            });
        }

        // Si no se enviaron respuestas, mostrar preguntas para responder (etapa 2)
        if (!respuesta1 || !respuesta2) {
            return res.render('recuperar', {
                etapa: 2,
                mensaje: null,
                preguntas: preguntasResult.recordset,
                usuario: usuario,
                tempPassword: null
            });
        }

        // Validar respuestas (ignorar mayúsculas/minúsculas y espacios)
        const respuestasDB = preguntasResult.recordset;

        if (
            respuesta1.trim().toLowerCase() !== respuestasDB[0].respuesta.trim().toLowerCase() ||
            respuesta2.trim().toLowerCase() !== respuestasDB[1].respuesta.trim().toLowerCase()
        ) {
            return res.render('recuperar', {
                etapa: 2,
                mensaje: '❌ Respuestas incorrectas.',
                preguntas: preguntasResult.recordset,
                usuario: usuario,
                tempPassword: null
            });
        }

        // Generar contraseña temporal y guardar
        const tempPassword = crypto.randomBytes(4).toString('hex');
        const hashedTempPassword = await bcrypt.hash(tempPassword, 10);

        await pool.request()
            .input('usuario', sql.VarChar, usuario)
            .input('password', sql.VarChar, hashedTempPassword)
            .query('UPDATE usuarios SET password = @password WHERE username = @usuario');

        // Mostrar contraseña temporal para copiar (etapa 3)
        res.render('recuperar', {
            etapa: 3,
            mensaje: '✅ Contraseña temporal generada. Copia y luego inicia sesión.',
            preguntas: null,
            tempPassword: tempPassword
        });

    } catch (err) {
        console.error('Error en recuperación:', err);
        res.render('recuperar', {
            etapa: 1,
            mensaje: '❌ Error al procesar la recuperación.',
            preguntas: null,
            tempPassword: null
        });
    }
});

// Registro
app.get('/registro', (req, res) => {
    res.render('registro', { mensaje: null, tipo: null }); // enviamos valores iniciales
});

app.post('/registro', async (req, res) => {
    const { nombre, apellido, usuario, clave, cargo, correo, pregunta1, respuesta1,pregunta2,respuesta2} = req.body;

    try {
        const pool = await sql.connect(config);
        const existe = await pool.request()
            .input('usuario', sql.VarChar, usuario)
            .query('SELECT * FROM usuarios WHERE username = @usuario');

        if (existe.recordset.length > 0) {
            return res.render('registro', {
                mensaje: '⚠️ El usuario ya existe. Intenta con otro.',
                tipo: 'error'
            });
        }

        const hashedPassword = await bcrypt.hash(clave, 10);

        const resultUsuario = await pool.request()
        .input('nombre', sql.VarChar, nombre)
        .input('apellido', sql.VarChar, apellido)
        .input('usuario', sql.VarChar, usuario)
        .input('clave', sql.VarChar, hashedPassword)
        .input('cargo', sql.VarChar, cargo )
        .input('correo', sql.VarChar, correo)
        .input('rol', sql.VarChar, 'usuario')
        .query(`INSERT INTO usuarios 
            (nombre, apellido, username, password, cargo, correo, rol) 
            OUTPUT INSERTED.id 
            VALUES (@nombre, @apellido, @usuario, @clave, @cargo, @correo, @rol)`);

        const idUsuario = resultUsuario.recordset[0].id;


        // Insertar pregunta 1
        await pool.request()
            .input('id_usuario', sql.Int, idUsuario)
            .input('pregunta', sql.VarChar, pregunta1)
            .input('respuesta', sql.VarChar, respuesta1)
            .query(`
                INSERT INTO preguntas_seguridad (id_usuario, pregunta, respuesta)
                VALUES (@id_usuario, @pregunta, @respuesta)
            `);

        // Insertar pregunta 2
        await pool.request()
            .input('id_usuario', sql.Int, idUsuario)
            .input('pregunta', sql.VarChar, pregunta2)
            .input('respuesta', sql.VarChar, respuesta2)
            .query(`
                INSERT INTO preguntas_seguridad (id_usuario, pregunta, respuesta)
                VALUES (@id_usuario, @pregunta, @respuesta)
            `);

        req.session.mensaje = '✅ Usuario registrado correctamente.';
        res.redirect('/');

    } catch (err) {
        console.error('Error al registrar:', err);
        res.render('registro', {
            mensaje: '❌ Ocurrió un error durante el registro.',
            tipo: 'error'
        });
    }
});

app.listen(3000, '0.0.0.0', () => {  
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
/////para el administrador de cuentas wp/////////////////////////////////////

// Gestión de usuarios
app.get('/admin/usuarios', async (req, res) => {
  try {
    if (req.session.usuario && req.session.rol === 'admin') {
      const pool = await sql.connect(config);
      const buscar = req.query.buscar || '';

      const result = await pool.request()
        .input('buscar', sql.VarChar, `%${buscar}%`)
        .query(`
          SELECT * FROM usuarios WHERE nombre LIKE @buscar OR apellido LIKE @buscar OR username LIKE @buscar
        `);
      const usuarios = result.recordset;

      // Leer y borrar mensaje de éxito en sesión
      const success = req.session.success;
      delete req.session.success;

      res.render('admin/usuarios', { usuarios, success, buscar });
    } else {
      res.redirect('/');
    }
  } catch (err) {
    console.error('Error al obtener usuarios:', err);
    res.status(500).send('Error interno del servidor');
  }
});

// Eliminar usuarios
app.delete('/admin/eliminarUsuario/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const pool = await sql.connect(config);
    await pool.request()
      .input('id', sql.Int, id)
      .query('DELETE FROM usuarios WHERE id = @id');
    res.sendStatus(200);
  } catch (err) {
    console.error('Error eliminando usuario:', err);
    res.sendStatus(500);
  }
});

// Mostrar formulario para editar usuario
app.get('/admin/editarUsuario/:id', async (req, res) => {
  const id = req.params.id;
  try {
    const pool = await sql.connect(config);
    const result = await pool.request()
      .input('id', sql.Int, id)
      .query('SELECT * FROM usuarios WHERE id = @id');

    if (result.recordset.length === 0) {
      return res.status(404).send('Usuario no encontrado');
    }

    const usuario = result.recordset[0];
    res.render('admin/editarUsuario', { usuario });
  } catch (err) {
    console.error('Error al cargar usuario para edición:', err);
    res.status(500).send('Error interno del servidor');
  }
});

// Procesar edición de usuario
app.post('/admin/editarUsuario/:id', async (req, res) => {
  const id = req.params.id;
  const { nombre, apellido, username, correo, rol } = req.body;

  try {
    const pool = await sql.connect(config);
    await pool.request()
      .input('id', sql.Int, id)
      .input('nombre', sql.VarChar, nombre)
      .input('apellido', sql.VarChar, apellido)
      .input('username', sql.VarChar, username)
      .input('correo', sql.VarChar, correo)
      .input('rol', sql.VarChar, rol)
      .query(`
        UPDATE usuarios 
        SET nombre = @nombre, apellido = @apellido, username = @username, correo = @correo, rol = @rol 
        WHERE id = @id
      `);

    res.redirect('/admin/usuarios');
  } catch (err) {
    console.error('Error al actualizar usuario:', err);
    res.status(500).send('Error interno al guardar cambios');
  }
});

// Mostrar formulario para agregar usuario
app.get('/admin/agregarUsuario', (req, res) => {
  if (req.session.usuario && req.session.rol === 'admin') {
    res.render('admin/agregarUsuario', { error: null, success: null, formData: {} });
  } else {
    res.redirect('/');
  }
});

// Procesar nuevo usuario
app.post('/admin/agregarUsuario', async (req, res) => {
  const { nombre, apellido, username, correo, password, cargo, rol } = req.body;

  // Validaciones básicas
  if (!nombre || !apellido || !username || !correo || !password || !cargo || !rol) {
    return res.status(400).send('Todos los campos son obligatorios');
  }

  if (!['admin', 'usuario'].includes(rol)) {
    return res.status(400).send('Rol inválido');
  }

  try {
    const pool = await sql.connect(config);

    // Verificar si usuario ya existe
    const usuarioExistente = await pool.request()
      .input('username', sql.VarChar, username)
      .query('SELECT id FROM usuarios WHERE username = @username');

    if (usuarioExistente.recordset.length > 0) {
      return res.render('admin/agregarUsuario', { 
        error: 'El nombre de usuario ya está registrado', 
        success: null,
        formData: { nombre, apellido, username, correo, cargo, rol }
      });
    }

    // Verificar si correo ya existe
    const correoExistente = await pool.request()
      .input('correo', sql.VarChar, correo)
      .query('SELECT id FROM usuarios WHERE correo = @correo');

    if (correoExistente.recordset.length > 0) {
      return res.render('admin/agregarUsuario', { 
        error: 'El correo electrónico ya está registrado', 
        success: null,
        formData: { nombre, apellido, username, correo, cargo, rol }
      });
    }

    // Encriptar contraseña
    const hashedPassword = await bcrypt.hash(password, 10);

    // Insertar usuario
    await pool.request()
      .input('nombre', sql.VarChar, nombre)
      .input('apellido', sql.VarChar, apellido)
      .input('username', sql.VarChar, username)
      .input('correo', sql.VarChar, correo)
      .input('password', sql.VarChar, hashedPassword)
      .input('cargo', sql.VarChar, cargo)
      .input('rol', sql.VarChar, rol)
      .query(`
        INSERT INTO usuarios (nombre, apellido, username, correo, password, cargo, rol)
        VALUES (@nombre, @apellido, @username, @correo, @password, @cargo, @rol)
      `);

    // Guardar mensaje de éxito en sesión y redirigir
    req.session.success = 'Usuario agregado correctamente';
    res.redirect('/admin/usuarios');
  } catch (err) {
    console.error('Error al agregar usuario:', err);
    res.render('admin/agregarUsuario', { error: 'Error interno al agregar usuario', success: null, formData: { nombre, apellido, username, correo, cargo, rol } });
  }
});

/*ruta para ver las notas de los usuarios*/
app.get('/admin/gestionarNotas', async (req, res) => {
  try {
    const busqueda = req.query.busqueda ? req.query.busqueda.trim() : '';

    if (!busqueda) {
      return res.render('admin/gestionarNotas', { notas: [], busqueda: '' });
    }

    // Separar en palabras para obtener nombre y apellido
    const partes = busqueda.split(' ');

    if (partes.length < 2) {
      return res.render('admin/gestionarNotas', {
        notas: [],
        busqueda,
        error: 'Por favor ingrese nombre y apellido separados por espacio.'
      });
    }

    const nombre = partes[0];
    const apellido = partes.slice(1).join(' ');

    await sql.connect(config);
    const request = new sql.Request();
    request.input('nombre', sql.VarChar, nombre);
    request.input('apellido', sql.VarChar, apellido);

    const query = `
      SELECT r.id, u.nombre, u.apellido, r.tema, r.puntaje, r.fecha
      FROM proyecto_login.dbo.resultados r
      INNER JOIN proyecto_login.dbo.usuarios u ON r.id_usuario = u.id
      WHERE LOWER(u.nombre) = LOWER(@nombre) AND LOWER(u.apellido) = LOWER(@apellido)
      ORDER BY r.fecha DESC
    `;

    const result = await request.query(query);

    res.render('admin/gestionarNotas', { notas: result.recordset, busqueda });
  } catch (error) {
    console.error(error);
    res.status(500).send('Error al buscar notas');
  }
});
