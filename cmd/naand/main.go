package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dergigi/naan/internal/node"
	"github.com/dergigi/naan/web/dashboard"
)

func main() {
	if len(os.Args) > 1 {
		fmt.Println("naand starts the local NAAN service. Use naan dashboard to configure it.")
		return
	}
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	l, err := net.Listen("tcp4", node.Address)
	if err != nil {
		return err
	}
	defer l.Close()
	n, err := node.Open(node.Directory(), node.Defaults())
	if err != nil {
		return err
	}
	defer n.Close()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	server := &http.Server{Handler: n.Handler(dashboard.Handler()), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	done := make(chan struct{})
	go func() { n.Run(ctx); close(done) }()
	go func() { <-ctx.Done(); server.Close() }()
	log.Print("NAAN listening on ", node.Address, ". Run naan dashboard to connect.")
	err = server.Serve(l)
	cancel()
	<-done
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
