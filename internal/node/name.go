package node

import (
	"database/sql"
	"fmt"
	"math/rand/v2"
)

// The dashboard uses the same vocabulary for unsaved rerolls.
type NameOptions struct {
	Adjectives, Breads []string
}

var names = NameOptions{
	Adjectives: []string{
		"Wobbly", "Sneaky", "Grumpy", "Cheeky", "Sassy", "Sleepy",
		"Wonky", "Saucy", "Jiggly", "Soggy", "Smug", "Toasty",
		"Floppy", "Giddy", "Clumsy", "Crispy", "Dizzy", "Doughy",
		"Spicy", "Squishy", "Loopy", "Hangry", "Bouncy", "Puffy",
	},
	Breads: []string{"Naan", "Flatbread", "Pita", "Roti", "Chapati", "Paratha", "Lavash"},
}

// Keep the fallback separate so an unnamed node still follows network defaults
// and can skip setup without creating a profile.
func defaultName(db *sql.DB) (string, error) {
	adjective := names.Adjectives[rand.IntN(len(names.Adjectives))]
	bread := names.Breads[rand.IntN(len(names.Breads))]
	candidate := fmt.Sprintf("%s %s %d", adjective, bread, 100+rand.IntN(900))
	if _, err := db.Exec("INSERT OR IGNORE INTO node_defaults(id,name) VALUES(1,?)", candidate); err != nil {
		return "", err
	}
	var name string
	err := db.QueryRow("SELECT name FROM node_defaults WHERE id=1").Scan(&name)
	return name, err
}
