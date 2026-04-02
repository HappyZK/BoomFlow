package main

import (
	"context"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"boomflow/component-library/internal/config"
	"boomflow/component-library/internal/database"
	"boomflow/component-library/internal/httpapi"
	"boomflow/component-library/internal/repository"
	"boomflow/component-library/internal/service"
	"boomflow/component-library/internal/storage"
)

func main() {
	cfg, err := config.FromEnv()
	if err != nil {
		log.Fatalf("configuration error: %v", err)
	}

	db, err := database.Connect(cfg.DSN)
	if err != nil {
		log.Fatalf("database connection failed: %v", err)
	}
	defer db.Close()

	if err := database.Migrate(db); err != nil {
		log.Fatalf("database migration failed: %v", err)
	}

	store, err := storage.NewFileStore(cfg.StorageDir)
	if err != nil {
		log.Fatalf("file store initialization failed: %v", err)
	}

	componentRepo := repository.NewComponentRepo(db)
	fileRepo := repository.NewFileRepo(db)
	paramRepo := repository.NewParamRepo(db)
	categoryRepo := repository.NewCategoryRepo(db)

	svc := service.NewComponentService(componentRepo, fileRepo, paramRepo, categoryRepo, store)

	server := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           httpapi.NewRouter(cfg, svc),
		ReadTimeout:       30 * time.Second,
		ReadHeaderTimeout: 10 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		log.Printf("BoomFlow Component Library server listening on %s", cfg.HTTPAddr)
		log.Printf("Public base URL: %s", cfg.PublicBaseURL)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server failed: %v", err)
		}
	}()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	log.Printf("shutting down component library server...")
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown error: %v", err)
	}
}
