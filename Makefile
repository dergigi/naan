SHELL := /bin/bash
.PHONY: build test linux
build:
	CGO_ENABLED=0 go build -trimpath -o bin/ ./cmd/...

test:
	go test ./...

linux:
	mkdir -p release/naan-linux-amd64
	GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o release/naan-linux-amd64/ ./cmd/...
	cp deploy/install.sh deploy/systemd/naand.service release/naan-linux-amd64/
	cd release && tar -czf naan-linux-amd64.tar.gz naan-linux-amd64/{naan,naand,install.sh,naand.service}
	cd release && shasum -a 256 naan-linux-amd64.tar.gz > SHA256SUMS
