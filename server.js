const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http, {
  maxHttpBufferSize: 5e6
});
const path = require('path');

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const usuariosOnline = {};
const historicoGrupo = [];
const historicoPrivado = {};

// Cria uma chave exclusiva e imutável para a dupla (ex: "privado_user1_user2")
function gerarSalaPrivada(idA, idB) {
  return 'privado_' + [idA, idB].sort().join('__');
}

io.on('connection', (socket) => {
  // 1. Conectar usuário
  socket.on('entrar', (dados) => {
    if (!dados || !dados.userId || !dados.nome) return;

    socket.userId = dados.userId;
    socket.nomeUsuario = dados.nome;

    // Sala pessoal do usuário (para receber notificações de novas mensagens privadas)
    socket.join(dados.userId);

    usuariosOnline[dados.userId] = {
      userId: dados.userId,
      nome: dados.nome,
      avatar: dados.avatar || 'https://flaticon.com'
    };

    io.emit('lista usuarios', Object.values(usuariosOnline));

    // Se entrou no Grupo
    if (dados.modo === 'grupo') {
      socket.join('sala_grupo');
      socket.emit('historico grupo', historicoGrupo);
    }

    // Se entrou no Individual (1 para 1)
    if (dados.modo === 'privado' && dados.paraId) {
      const salaPrivada = gerarSalaPrivada(dados.userId, dados.paraId);
      socket.join(salaPrivada);
      socket.emit('historico privado', historicoPrivado[salaPrivada] || []);
    }
  });

  // 2. Mensagem em Grupo (Todos na sala_grupo veem)
  socket.on('mensagem grupo', (data) => {
    if (!socket.userId) return;

    historicoGrupo.push(data);
    if (historicoGrupo.length > 100) historicoGrupo.shift();

    io.to('sala_grupo').emit('mensagem grupo', data);
  });

  // 3. Mensagem Individual (Apenas os 2 participantes veem)
  socket.on('mensagem privada', (data) => {
    if (!socket.userId || !data.paraId) return;

    // Garante que o remetente é o próprio usuário autenticado no socket
    data.deId = socket.userId;

    const salaPrivada = gerarSalaPrivada(socket.userId, data.paraId);
    if (!historicoPrivado[salaPrivada]) historicoPrivado[salaPrivada] = [];
    historicoPrivado[salaPrivada].push(data);

    // Envia SOMENTE para a sala exclusiva dos dois
    io.to(salaPrivada).emit('mensagem privada', data);

    // Avisa o destinatário caso ele esteja na tela de Grupo ou em outra conversa
    io.to(data.paraId).emit('notificacao privada', {
      deId: socket.userId,
      deNome: data.nome
    });
  });

  // 4. Desconectar
  socket.on('disconnect', () => {
    if (socket.userId) {
      // Pequeno atraso para evitar piscar na lista durante troca de página (talk <-> privado)
      const idDesconectado = socket.userId;
      setTimeout(() => {
        const socketsAtivos = io.sockets.adapter.rooms.get(idDesconectado);
        if (!socketsAtivos || socketsAtivos.size === 0) {
          delete usuariosOnline[idDesconectado];
          io.emit('lista usuarios', Object.values(usuariosOnline));
        }
      }, 1500);
    }
  });
});

const PORT = process.env.PORT || 3000;
const LINK = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;

http.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT} - Link: ${LINK}`);
});