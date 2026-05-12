unless(boundp('boomflow_skill_password)
	boomflow_skill_password = getShellEnvVar("BOOMFLOW_ALLEGRO_SKILL_PASSWORD")
	unless(boomflow_skill_password && boomflow_skill_password != ""
		boomflow_skill_password = "boomflow-skill-password-v1"
	)
)

procedure( boomflow_encrypted_path(fileName)
let((base)
	base = get_filename(piport)
	when(base == nil || base == ""
		base = getWorkingDir()
	)
	base = axlOSSlash(base)
	strcat(car(axlDMFileParts(base)) "/" fileName)
)
)

load(boomflow_encrypted_path("boomflow_bridge.ile") boomflow_skill_password)
