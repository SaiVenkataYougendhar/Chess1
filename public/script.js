// Global Game State
let game = null;
let gameMode = 'local'; // 'local', 'computer', 'multiplayer'
let selectedSquare = null;
let possibleMoves = [];

// Socket.io for multiplayer
let socket = io();
let currentRoom = null;
let myColor = 'w';

// Socket Event Listeners
socket.on('room_created', (roomId) => {
    currentRoom = roomId;
    initGame('multiplayer');
    myColor = 'w';
    document.getElementById('room-info').textContent = `Room: ${roomId} (White)`;
});

socket.on('room_joined', (roomId) => {
    currentRoom = roomId;
    initGame('multiplayer');
});

socket.on('game_state', (data) => {
    game.load(data.fen);
    myColor = data.color;

    let colorText = myColor === 'w' ? 'White' : (myColor === 'b' ? 'Black' : 'Spectator');
    document.getElementById('room-info').textContent = `Room: ${currentRoom} (${colorText})`;

    renderBoard();
    updateStatus();
    update3DView();
});

socket.on('move_made', (data) => {
    if (gameMode === 'multiplayer') {
        game.load(data.fen);
        selectedSquare = null;
        possibleMoves = [];
        renderBoard();
        updateStatus();
        update3DView();
    }
});

socket.on('room_error', (msg) => {
    document.getElementById('multiplayer-status').textContent = msg;
});

socket.on('player_joined', (msg) => {
    document.getElementById('multiplayer-status').textContent = msg;
});

socket.on('player_disconnected', (msg) => {
    document.getElementById('multiplayer-status').textContent = msg;
});

// Stockfish Worker (init later)
let stockfish = null;
let computerDepth = 1;

// Unicode mapping for chess pieces
const PIECE_UNICODE = {
    'p': '♟', 'r': '♜', 'n': '♞', 'b': '♝', 'q': '♛', 'k': '♚',
    'P': '♟', 'R': '♜', 'N': '♞', 'B': '♝', 'Q': '♛', 'K': '♚'
};

// UI Navigation
function showMenu(menuId) {
    document.getElementById('main-menu').style.display = 'none';
    document.getElementById('computer-menu').style.display = 'none';
    document.getElementById('multiplayer-menu').style.display = 'none';
    document.getElementById('settings-menu').style.display = 'none';
    document.getElementById('game-container').style.display = 'none';
    document.getElementById(menuId).style.display = 'flex';
}

function showMainMenu() { showMenu('main-menu'); }
function showComputerMenu() { showMenu('computer-menu'); }
function showMultiplayerMenu() { showMenu('multiplayer-menu'); }
function showSettings() { showMenu('settings-menu'); }

function updateSettings() {
    const boardTheme = document.getElementById('board-theme').value;
    const pieceStyle = document.getElementById('piece-style').value;
    const board = document.getElementById('chessboard');

    // Preserve view classes
    const viewClass = board.classList.contains('view-b') ? 'view-b' : 'view-w';
    board.className = `board-theme-${boardTheme} piece-style-${pieceStyle} ${viewClass}`;
}

function update3DView() {
    const board = document.getElementById('chessboard');

    // Determine whose perspective to show
    let viewColor = 'w';
    if (gameMode === 'local') {
        // In local play, flip the board to face the player whose turn it is
        viewColor = game.turn();
    } else {
        // In computer or multiplayer, keep it facing the user's color
        viewColor = myColor === 'b' ? 'b' : 'w';
    }

    if (viewColor === 'b') {
        board.classList.remove('view-w');
        board.classList.add('view-b');
    } else {
        board.classList.remove('view-b');
        board.classList.add('view-w');
    }
}

// -----------------------------------------------------
// CHESS LOGIC & RENDERING
// -----------------------------------------------------

function initGame(mode) {
    gameMode = mode;
    game = new Chess();
    selectedSquare = null;
    possibleMoves = [];
    myColor = 'w';
    document.getElementById('room-info').textContent = '';
    renderBoard();
    updateStatus();
    update3DView();
    showMenu('game-container');
}

function startLocalGame() {
    initGame('local');
}

function renderBoard() {
    const boardDiv = document.getElementById('chessboard');
    boardDiv.innerHTML = '';

    // We render from a1 at bottom-left to h8 at top-right for White
    // CSS 3D Transforms now handle flipping the board for Black
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const ranks = ['8', '7', '6', '5', '4', '3', '2', '1'];

    for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
            const file = files[f];
            const rank = ranks[r];
            const square = file + rank;

            const isLight = (f + r) % 2 !== 0; // standard chessboard coloring logic

            const squareDiv = document.createElement('div');
            squareDiv.className = `square ${isLight ? 'light' : 'dark'}`;
            squareDiv.dataset.square = square;

            // Highlight selected
            if (selectedSquare === square) {
                squareDiv.classList.add('selected');
            }
            // Highlight possible moves
            if (possibleMoves.some(m => m.to === square)) {
                squareDiv.classList.add('move');
            }

            const piece = game.get(square);
            if (piece) {
                const pieceDiv = document.createElement('div');
                pieceDiv.className = `piece ${piece.color === 'w' ? 'white' : 'black'}`;
                pieceDiv.textContent = PIECE_UNICODE[piece.type];
                squareDiv.appendChild(pieceDiv);
            }

            squareDiv.onclick = () => onSquareClick(square);
            boardDiv.appendChild(squareDiv);
        }
    }
}

function onSquareClick(square) {
    // If game is over, do nothing
    if (game.game_over()) return;

    // In multiplayer or vs computer, only allow clicks on our turn
    if (gameMode === 'computer' && game.turn() !== myColor) return;
    if (gameMode === 'multiplayer' && game.turn() !== myColor) return;
    if (myColor === 'spectator') return;

    const piece = game.get(square);

    // If a piece is already selected, try to move
    if (selectedSquare) {
        const moveDetails = possibleMoves.find(m => m.to === square);
        if (moveDetails) {
            makeMove(moveDetails);
            return;
        }

        // If clicked on own piece again, just re-select
        if (piece && piece.color === game.turn()) {
            selectSquare(square);
            return;
        }

        // If clicked on empty or invalid, deselect
        selectedSquare = null;
        possibleMoves = [];
        renderBoard();
        return;
    }

    // Select a piece if it's the current player's turn
    if (piece && piece.color === game.turn()) {
        selectSquare(square);
    }
}

function selectSquare(square) {
    selectedSquare = square;
    possibleMoves = game.moves({ square: square, verbose: true });
    renderBoard();
}

function makeMove(move) {
    // For pawn promotion, default to Queen for simplicity
    // In a full implementation, you'd show a UI prompt
    if (move.flags.includes('p') || move.flags.includes('c')) {
        move.promotion = 'q';
    }

    const result = game.move(move);

    if (result) {
        selectedSquare = null;
        possibleMoves = [];
        renderBoard();
        updateStatus();
        update3DView();

        // If computer mode, trigger computer move
        if (gameMode === 'computer' && !game.game_over()) {
            setTimeout(makeComputerMove, 10);
        }

        // If multiplayer, emit move
        if (gameMode === 'multiplayer') {
            socket.emit('make_move', { roomId: currentRoom, move: result.san });
        }
    }
}

function updateStatus() {
    let status = '';
    let moveColor = game.turn() === 'w' ? 'White' : 'Black';

    if (game.in_checkmate()) {
        status = `Game over, ${moveColor} is in checkmate.`;
    } else if (game.in_draw()) {
        status = 'Game drawn';
    } else {
        status = `${moveColor} to move`;
        if (game.in_check()) {
            status += ', ' + moveColor + ' is in check';
        }
    }

    document.getElementById('status').textContent = status;
}

function resetGame() {
    if (gameMode === 'multiplayer') {
        alert("Cannot reset a multiplayer game yet.");
        return;
    }
    game.reset();
    selectedSquare = null;
    possibleMoves = [];
    renderBoard();
    updateStatus();

    if (gameMode === 'computer' && myColor === 'b') {
        setTimeout(makeComputerMove, 10);
    }
}

function showMainMenuAndQuit() {
    if (gameMode === 'multiplayer' && currentRoom) {
        // Disconnect or leave logic
        currentRoom = null;
    }
    gameMode = null;
    showMainMenu();
}

// Initialize Stockfish Web Worker
if (typeof Worker !== 'undefined') {
    stockfish = new Worker('stockfish.js');
    stockfish.onmessage = function(event) {
        const line = event.data;
        if (line && typeof line === 'string' && line.startsWith('bestmove')) {
            const move = line.split(' ')[1];
            if (move && move !== '(none)') {
                // Stockfish returns format like e2e4 or e7e8q
                const from = move.substring(0, 2);
                const to = move.substring(2, 4);
                const promotion = move.length > 4 ? move[4] : undefined;

                game.move({ from, to, promotion });
                renderBoard();
                updateStatus();
        update3DView();
            }
        }
    };
}

function startComputerGame(depth) {
    computerDepth = depth;
    initGame('computer');
    // Randomize color? Let's just default to white for simplicity,
    // or let the user choose in a future update.
    myColor = 'w';
}

function makeComputerMove() {
    if (gameMode !== 'computer' || game.game_over() || stockfish === null) return;

    // Set position and ask for best move
    stockfish.postMessage('position fen ' + game.fen());
    stockfish.postMessage('go depth ' + computerDepth);
}

function createRoom() {
    const roomId = document.getElementById('room-id').value;
    const password = document.getElementById('room-pass').value;
    if (!roomId) {
        document.getElementById('multiplayer-status').textContent = 'Please enter a Room ID';
        return;
    }
    document.getElementById('multiplayer-status').textContent = 'Creating room...';
    socket.emit('create_room', { roomId, password });
}

function joinRoom() {
    const roomId = document.getElementById('room-id').value;
    const password = document.getElementById('room-pass').value;
    if (!roomId) {
        document.getElementById('multiplayer-status').textContent = 'Please enter a Room ID';
        return;
    }
    document.getElementById('multiplayer-status').textContent = 'Joining room...';
    socket.emit('join_room', { roomId, password });
}

// Initial Setup
updateSettings();
showMainMenu();
