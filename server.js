const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Chess } = require('chess.js');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = {};

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('create_room', (data) => {
        const { roomId, password } = data;
        if (rooms[roomId]) {
            socket.emit('room_error', 'Room already exists');
        } else {
            rooms[roomId] = {
                password,
                game: new Chess(),
                players: { w: socket.id, b: null },
                spectators: []
            };
            socket.join(roomId);
            socket.emit('room_created', roomId);
            socket.emit('game_state', {
                fen: rooms[roomId].game.fen(),
                color: 'w'
            });
        }
    });

    socket.on('join_room', (data) => {
        const { roomId, password } = data;
        const room = rooms[roomId];
        if (!room) {
            socket.emit('room_error', 'Room not found');
        } else if (room.password !== password) {
            socket.emit('room_error', 'Incorrect password');
        } else {
            socket.join(roomId);
            if (!room.players.b && room.players.w !== socket.id) {
                room.players.b = socket.id;
                socket.emit('room_joined', roomId);
                socket.emit('game_state', {
                    fen: room.game.fen(),
                    color: 'b'
                });
                io.to(roomId).emit('player_joined', 'Black player joined');
            } else {
                room.spectators.push(socket.id);
                socket.emit('room_joined', roomId);
                socket.emit('game_state', {
                    fen: room.game.fen(),
                    color: 'spectator'
                });
            }
        }
    });

    socket.on('make_move', (data) => {
        const { roomId, move } = data;
        const room = rooms[roomId];
        if (room) {
            try {
                // Ensure only the correct player can make a move
                const colorToMove = room.game.turn(); // 'w' or 'b'
                const isCorrectPlayer = (colorToMove === 'w' && room.players.w === socket.id) ||
                                        (colorToMove === 'b' && room.players.b === socket.id);

                if (isCorrectPlayer) {
                    const result = room.game.move(move);
                    if (result) {
                        io.to(roomId).emit('move_made', {
                            move: result,
                            fen: room.game.fen()
                        });
                    }
                }
            } catch (e) {
                console.error('Invalid move attempted:', e);
            }
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        // Handle player disconnects if needed (e.g. notify opponent)
        for (const roomId in rooms) {
            const room = rooms[roomId];
            if (room.players.w === socket.id) {
                io.to(roomId).emit('player_disconnected', 'White player left');
                room.players.w = null;
            } else if (room.players.b === socket.id) {
                io.to(roomId).emit('player_disconnected', 'Black player left');
                room.players.b = null;
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
});
